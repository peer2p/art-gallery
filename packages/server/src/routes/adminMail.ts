import { and, desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  emailTemplateKeySchema,
  previewEmailTemplateSchema,
  sendTestEmailSchema,
  updateEmailTemplateSchema,
  type EmailTemplateKey,
  type SupportedLocale,
} from '@art-gallery/shared';
import { requireAdmin } from '../auth.js';
import type { AppConfig } from '../config.js';
import type { Database } from '../db/index.js';
import { emailLogs, emailTemplates } from '../db/schema.js';
import { ALL_EMAIL_TEMPLATE_KEYS, EMAIL_TEMPLATE_REGISTRY } from '../emailTemplates.js';
import type { MailService } from '../mailer.js';

export function registerAdminMailRoutes(
  app: FastifyInstance,
  db: Database,
  config: AppConfig,
  mailer: MailService,
): void {
  const adminGuard = requireAdmin(config, db);

  // List all email templates with defaults merged with DB overrides
  app.get('/api/admin/email-templates', { preHandler: adminGuard }, async (request) => {
    const query = request.query as { locale?: string };
    const locale: SupportedLocale = query.locale === 'de' ? 'de' : 'en';

    const items = await Promise.all(
      ALL_EMAIL_TEMPLATE_KEYS.map(async (key) => {
        const record = await mailer.getTemplateRecord(key, locale);
        return {
          key,
          locale,
          subject: record.subject,
          bodyHtml: record.bodyHtml,
          isCustom: record.isCustom,
          placeholders: EMAIL_TEMPLATE_REGISTRY[key].placeholders,
        };
      }),
    );

    return { locale, items };
  });

  // Update a specific template for a locale
  app.put('/api/admin/email-templates/:key/:locale', { preHandler: adminGuard }, async (request, reply) => {
    const params = request.params as { key: string; locale: string };
    const keyParsed = emailTemplateKeySchema.safeParse(params.key);
    if (!keyParsed.success) {
      return reply.status(400).send({ error: 'Unknown email template key' });
    }
    const locale: SupportedLocale = params.locale === 'de' ? 'de' : 'en';

    const bodyParsed = updateEmailTemplateSchema.safeParse(request.body);
    if (!bodyParsed.success) {
      return reply.status(400).send({ error: 'Invalid template payload', details: bodyParsed.error.flatten() });
    }

    const key: EmailTemplateKey = keyParsed.data;
    const updatedByUserId =
      request.authUser?.id && request.authUser.id !== 'env-owner' ? request.authUser.id : null;

    const [existing] = await db
      .select({ id: emailTemplates.id })
      .from(emailTemplates)
      .where(and(eq(emailTemplates.key, key), eq(emailTemplates.locale, locale)))
      .limit(1);

    if (existing) {
      await db
        .update(emailTemplates)
        .set({
          subject: bodyParsed.data.subject,
          bodyHtml: bodyParsed.data.bodyHtml,
          updatedByUserId,
          updatedAt: new Date(),
        })
        .where(eq(emailTemplates.id, existing.id));
    } else {
      await db.insert(emailTemplates).values({
        key,
        locale,
        subject: bodyParsed.data.subject,
        bodyHtml: bodyParsed.data.bodyHtml,
        updatedByUserId,
      });
    }

    return { ok: true, key, locale };
  });

  // Reset a template back to its built-in default
  app.post('/api/admin/email-templates/:key/:locale/reset', { preHandler: adminGuard }, async (request, reply) => {
    const params = request.params as { key: string; locale: string };
    const keyParsed = emailTemplateKeySchema.safeParse(params.key);
    if (!keyParsed.success) {
      return reply.status(400).send({ error: 'Unknown email template key' });
    }
    const locale: SupportedLocale = params.locale === 'de' ? 'de' : 'en';

    await db
      .delete(emailTemplates)
      .where(and(eq(emailTemplates.key, keyParsed.data), eq(emailTemplates.locale, locale)));

    const fallback = EMAIL_TEMPLATE_REGISTRY[keyParsed.data].defaults[locale];
    return { ok: true, key: keyParsed.data, locale, subject: fallback.subject, bodyHtml: fallback.bodyHtml };
  });

  // Render live HTML preview with sample data
  app.post('/api/admin/email-templates/preview', { preHandler: adminGuard }, async (request, reply) => {
    const parsed = previewEmailTemplateSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Invalid preview payload', details: parsed.error.flatten() });
    }

    const rendered = await mailer.renderTemplate({
      key: parsed.data.key,
      locale: parsed.data.locale,
      overrideSubject: parsed.data.subject,
      overrideBodyHtml: parsed.data.bodyHtml,
    });

    return rendered;
  });

  // Send a test email
  app.post('/api/admin/email/test', { preHandler: adminGuard }, async (request, reply) => {
    const parsed = sendTestEmailSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Invalid test email payload', details: parsed.error.flatten() });
    }

    const key = parsed.data.templateKey ?? 'artist_invite';
    const rendered = await mailer.renderTemplate({
      key,
      locale: parsed.data.locale,
    });

    const result = await mailer.sendRawEmail({
      templateKey: `test:${key}`,
      to: parsed.data.to,
      subject: `[TEST] ${rendered.subject}`,
      html: rendered.html,
      text: rendered.text,
    });

    if (!result.sent) {
      return reply.status(502).send({ error: result.error ?? 'Failed to send test email' });
    }
    return { ok: true, simulated: result.simulated ?? false };
  });

  // List recent email delivery logs
  app.get('/api/admin/email-logs', { preHandler: adminGuard }, async () => {
    const items = await db.select().from(emailLogs).orderBy(desc(emailLogs.createdAt)).limit(50);
    return { items };
  });

  // Retry a failed email log
  app.post('/api/admin/email-logs/:id/retry', { preHandler: adminGuard }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const [log] = await db.select().from(emailLogs).where(eq(emailLogs.id, id)).limit(1);
    if (!log) {
      return reply.status(404).send({ error: 'Email log not found' });
    }

    const payload = log.payloadJson as
      | { templateKey?: Exclude<EmailTemplateKey, 'master_layout'>; locale?: SupportedLocale; variables?: Record<string, string> }
      | null;
    if (!payload?.templateKey || !payload.variables) {
      return reply.status(400).send({ error: 'This email log cannot be retried automatically' });
    }

    const result = await mailer.sendTemplatedEmail({
      templateKey: payload.templateKey,
      locale: payload.locale ?? 'en',
      to: log.recipientEmail,
      variables: payload.variables,
    });

    if (!result.sent) {
      return reply.status(502).send({ error: result.error ?? 'Retry failed' });
    }
    return { ok: true, simulated: result.simulated ?? false };
  });
}
