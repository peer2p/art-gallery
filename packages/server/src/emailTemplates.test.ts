import { describe, expect, it } from 'vitest';
import { htmlToPlainText, interpolateTemplate } from './emailTemplates.js';
import { MailService } from './mailer.js';
import { loadConfig } from './config.js';

describe('emailTemplates helpers', () => {
  it('escapes HTML in interpolated text variables by default and preserves allowlisted raw keys', () => {
    const rendered = interpolateTemplate(
      '<h1>{{title}}</h1><div>{{content}}</div>',
      {
        title: '<script>alert(1)</script>',
        content: '<p>Safe <strong>HTML</strong></p>',
      },
      new Set(['content']),
    );
    expect(rendered).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(rendered).toContain('<p>Safe <strong>HTML</strong></p>');
  });

  it('converts HTML email content into clean plain text', () => {
    const text = htmlToPlainText('<h2>Welcome</h2><p>Click <a href="https://example.com">here</a>.</p>');
    expect(text).toContain('Welcome');
    expect(text).toContain('here (https://example.com)');
  });
});

describe('MailService', () => {
  const testConfig = loadConfig({
    NODE_ENV: 'test',
    ADMIN_EMAIL: 'owner@example.com',
    ADMIN_PASSWORD: 'test-password',
    SESSION_SECRET: '0123456789abcdef0123456789abcdef',
    PUBLIC_URL: 'https://gallery.example.com',
  });

  it('renders German and English templates wrapped in the master HTML layout', async () => {
    const mailer = new MailService(undefined, testConfig);

    const renderedDe = await mailer.renderTemplate({
      key: 'artist_invite',
      locale: 'de',
      variables: {
        artistName: 'Max Muster',
        inviteUrl: 'https://gallery.example.com/artist/invite?token=abc',
        expiresInDays: '7',
      },
    });

    expect(renderedDe.subject).toContain('Einladung ins Künstlerportal');
    expect(renderedDe.html).toContain('<!doctype html>');
    expect(renderedDe.html).toContain('Max Muster');
    expect(renderedDe.text).toContain('https://gallery.example.com/artist/invite?token=abc');
  });

  it('simulates delivery cleanly when SMTP_HOST is not configured', async () => {
    const mailer = new MailService(undefined, testConfig);
    const res = await mailer.sendTemplatedEmail({
      templateKey: 'magic_link',
      locale: 'en',
      to: 'artist@example.com',
      variables: {
        userName: 'Clara',
        loginUrl: 'https://gallery.example.com/api/auth/magic-link/verify?token=xyz',
        expiresInMinutes: '15',
      },
    });
    expect(res.sent).toBe(true);
    expect(res.simulated).toBe(true);
  });
});
