import { describe, expect, it } from 'vitest';
import { buildInquiryNotificationEmail, buildNewsletterConfirmEmail } from './mailer.js';

describe('@art-gallery/server i18n mailer', () => {
  it('renders localized German emails for de Accept-Language', () => {
    const mail = buildNewsletterConfirmEmail('de-DE,de;q=0.9', 'https://gallery.test/confirm/123');
    expect(mail.subject).toContain('bestätigen');
    expect(mail.text).toContain('https://gallery.test/confirm/123');
  });

  it('falls back to English emails for unsupported locales', () => {
    const mail = buildInquiryNotificationEmail('es-ES,es;q=0.9', {
      artworkTitle: 'Horizon IV',
      visitorName: 'Ada',
      visitorEmail: 'ada@example.com',
      message: 'Interested in buying.',
    });
    expect(mail.subject).toBe('New inquiry for “Horizon IV”');
    expect(mail.text).toContain('Ada');
  });
});
