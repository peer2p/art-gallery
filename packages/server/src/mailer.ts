import nodemailer from 'nodemailer';
import { and, eq } from 'drizzle-orm';
import {
  createTranslator,
  resolveLocale,
  type EmailTemplateKey,
  type SupportedLocale,
} from '@art-gallery/shared';
import type { AppConfig } from './config.js';
import type { Database } from './db/index.js';
import { emailLogs, emailTemplates, gallerists, instanceSettings } from './db/schema.js';
import { getEffectiveSmtpConfig } from './auth.js';
import {
  EMAIL_TEMPLATE_REGISTRY,
  escapeEmailHtml,
  htmlToPlainText,
  interpolateTemplate,
} from './emailTemplates.js';

export interface EmailMessage {
  subject: string;
  text: string;
  html?: string;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

export interface SendTemplatedEmailParams {
  templateKey: Exclude<EmailTemplateKey, 'master_layout'>;
  locale?: SupportedLocale;
  to: string;
  variables: Record<string, string>;
}

export interface SendEmailResult {
  sent: boolean;
  simulated?: boolean;
  error?: string;
  logId?: string;
}

// Legacy helpers preserved for backward compatibility with existing tests
export function buildNewsletterConfirmEmail(acceptLanguage: string | undefined, confirmUrl: string): EmailMessage {
  const t = createTranslator(resolveLocale(acceptLanguage));
  return {
    subject: t('email.newsletterConfirmSubject'),
    text: t('email.newsletterConfirmBody', { url: confirmUrl }),
  };
}

export function buildInquiryNotificationEmail(
  acceptLanguage: string | undefined,
  params: { artworkTitle: string; visitorName: string; visitorEmail: string; message: string },
): EmailMessage {
  const t = createTranslator(resolveLocale(acceptLanguage));
  return {
    subject: t('email.inquiryNotificationSubject', { artworkTitle: params.artworkTitle }),
    text: t('email.inquiryNotificationBody', {
      visitorName: params.visitorName,
      visitorEmail: params.visitorEmail,
      message: params.message,
    }),
  };
}

export class MailService {
  constructor(
    private readonly db: Database | undefined,
    private readonly config: AppConfig,
  ) {}

  async getGalleryBranding(): Promise<{
    galleryTitle: string;
    accentColor: string;
    logoHtml: string;
    galleryAddress: string;
    footerLinksHtml: string;
  }> {
    let galleryTitle = '3D Art Gallery';
    let accentColor = '#1f2937';
    let logoHtml = '';
    let galleryAddress = '';
    const footerLinks: string[] = [];

    if (this.db) {
      try {
        const [settings] = await this.db.select().from(instanceSettings).limit(1);
        if (settings?.galleryTitle) galleryTitle = settings.galleryTitle;
        if (settings?.imprintUrl) {
          footerLinks.push(`<a href="${escapeEmailHtml(settings.imprintUrl)}" style="color:#6b7280;">Imprint</a>`);
        }
        if (settings?.privacyPolicyUrl) {
          footerLinks.push(
            `<a href="${escapeEmailHtml(settings.privacyPolicyUrl)}" style="color:#6b7280;">Privacy</a>`,
          );
        }

        const [gallerist] = await this.db
          .select()
          .from(gallerists)
          .where(eq(gallerists.isActive, true))
          .limit(1);
        if (gallerist) {
          if (gallerist.title) galleryTitle = gallerist.title;
          if (gallerist.themeConfig?.accentColor) accentColor = gallerist.themeConfig.accentColor;
          if (gallerist.address) galleryAddress = gallerist.address;
          if (gallerist.website) {
            footerLinks.unshift(
              `<a href="${escapeEmailHtml(gallerist.website)}" style="color:#6b7280;">Website</a>`,
            );
          }
          if (gallerist.logoAssetId) {
            const logoUrl = `${this.config.PUBLIC_URL.replace(/\/+$/, '')}/api/assets/${gallerist.logoAssetId}/original`;
            logoHtml = `<img src="${escapeEmailHtml(logoUrl)}" alt="${escapeEmailHtml(galleryTitle)}" style="max-height:40px;max-width:180px;display:block;margin-bottom:8px;" />`;
          }
        }
      } catch {
        // Fallback to default branding when DB is mocked/unavailable
      }
    }

    return {
      galleryTitle,
      accentColor,
      logoHtml,
      galleryAddress,
      footerLinksHtml: footerLinks.join(' · '),
    };
  }

  async getTemplateRecord(
    key: EmailTemplateKey,
    locale: SupportedLocale,
  ): Promise<{ subject: string; bodyHtml: string; isCustom: boolean }> {
    const fallback = EMAIL_TEMPLATE_REGISTRY[key].defaults[locale] ?? EMAIL_TEMPLATE_REGISTRY[key].defaults.en;
    if (!this.db) {
      return { ...fallback, isCustom: false };
    }
    try {
      const [row] = await this.db
        .select()
        .from(emailTemplates)
        .where(and(eq(emailTemplates.key, key), eq(emailTemplates.locale, locale)))
        .limit(1);
      if (row) {
        return { subject: row.subject, bodyHtml: row.bodyHtml, isCustom: true };
      }
    } catch {
      // Fallback to default
    }
    return { ...fallback, isCustom: false };
  }

  async renderTemplate(params: {
    key: EmailTemplateKey;
    locale: SupportedLocale;
    variables?: Record<string, string>;
    overrideSubject?: string;
    overrideBodyHtml?: string;
  }): Promise<RenderedEmail> {
    const branding = await this.getGalleryBranding();
    const vars: Record<string, string> = {
      galleryTitle: branding.galleryTitle,
      ...EMAIL_TEMPLATE_REGISTRY[params.key].sampleData,
      ...(params.variables ?? {}),
    };

    const masterRecord = await this.getTemplateRecord('master_layout', params.locale);
    const tplRecord = await this.getTemplateRecord(params.key, params.locale);

    const rawSubject = params.overrideSubject ?? tplRecord.subject;
    const rawBody = params.overrideBodyHtml ?? tplRecord.bodyHtml;

    if (params.key === 'master_layout') {
      const html = interpolateTemplate(
        rawBody,
        {
          subject: vars.subject ?? branding.galleryTitle,
          galleryTitle: branding.galleryTitle,
          accentColor: branding.accentColor,
          logoHtml: branding.logoHtml,
          content: vars.content ?? EMAIL_TEMPLATE_REGISTRY.master_layout.sampleData.content,
          galleryAddress: branding.galleryAddress || vars.galleryAddress || '',
          footerLinksHtml: branding.footerLinksHtml || vars.footerLinksHtml || '',
        },
        new Set(['content', 'logoHtml', 'footerLinksHtml']),
      );
      return { subject: rawSubject, html, text: htmlToPlainText(html) };
    }

    const subject = interpolateTemplate(rawSubject, vars);
    const innerHtml = interpolateTemplate(rawBody, vars);
    const fullHtml = interpolateTemplate(
      masterRecord.bodyHtml,
      {
        subject,
        galleryTitle: branding.galleryTitle,
        accentColor: branding.accentColor,
        logoHtml: branding.logoHtml,
        content: innerHtml,
        galleryAddress: branding.galleryAddress,
        footerLinksHtml: branding.footerLinksHtml,
      },
      new Set(['content', 'logoHtml', 'footerLinksHtml']),
    );

    return {
      subject,
      html: fullHtml,
      text: htmlToPlainText(innerHtml),
    };
  }

  async sendTemplatedEmail(params: SendTemplatedEmailParams): Promise<SendEmailResult> {
    const locale = params.locale ?? 'en';
    const rendered = await this.renderTemplate({
      key: params.templateKey,
      locale,
      variables: params.variables,
    });
    return this.sendRawEmail({
      templateKey: params.templateKey,
      to: params.to,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      payloadJson: { templateKey: params.templateKey, locale, variables: params.variables },
    });
  }

  async sendRawEmail(params: {
    templateKey: string;
    to: string;
    subject: string;
    html: string;
    text: string;
    payloadJson?: Record<string, unknown>;
  }): Promise<SendEmailResult> {
    const smtp = await getEffectiveSmtpConfig(this.db, this.config);

    if (!smtp.host) {
      // No SMTP configured — simulate delivery cleanly for local dev/testing
      let logId: string | undefined;
      if (this.db) {
        try {
          const [log] = await this.db
            .insert(emailLogs)
            .values({
              templateKey: params.templateKey,
              recipientEmail: params.to,
              subject: params.subject,
              status: 'sent',
              errorMessage: 'SMTP not configured (logged locally)',
              payloadJson: params.payloadJson ?? null,
            })
            .returning({ id: emailLogs.id });
          logId = log?.id;
        } catch {
          // Ignore in unit tests without DB
        }
      }
      return { sent: true, simulated: true, logId };
    }

    try {
      const transporter = nodemailer.createTransport({
        host: smtp.host,
        port: smtp.port,
        secure: smtp.secure,
        auth: smtp.user ? { user: smtp.user, pass: smtp.pass } : undefined,
      });

      await transporter.sendMail({
        from: smtp.from || `3D Art Gallery <${this.config.ADMIN_EMAIL}>`,
        to: params.to,
        subject: params.subject,
        html: params.html,
        text: params.text,
      });

      let logId: string | undefined;
      if (this.db) {
        try {
          const [log] = await this.db
            .insert(emailLogs)
            .values({
              templateKey: params.templateKey,
              recipientEmail: params.to,
              subject: params.subject,
              status: 'sent',
              payloadJson: params.payloadJson ?? null,
            })
            .returning({ id: emailLogs.id });
          logId = log?.id;
        } catch {
          // Ignore logging failure
        }
      }
      return { sent: true, logId };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      let logId: string | undefined;
      if (this.db) {
        try {
          const [log] = await this.db
            .insert(emailLogs)
            .values({
              templateKey: params.templateKey,
              recipientEmail: params.to,
              subject: params.subject,
              status: 'failed',
              errorMessage: message,
              payloadJson: params.payloadJson ?? null,
            })
            .returning({ id: emailLogs.id });
          logId = log?.id;
        } catch {
          // Ignore logging failure
        }
      }
      return { sent: false, error: message, logId };
    }
  }
}
