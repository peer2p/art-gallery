import type { EmailTemplateKey, SupportedLocale } from '@art-gallery/shared';

export interface EmailTemplateDefinition {
  key: EmailTemplateKey;
  placeholders: readonly string[];
  sampleData: Record<string, string>;
  defaults: Record<SupportedLocale, { subject: string; bodyHtml: string }>;
}

const DEFAULT_MASTER_LAYOUT_EN = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>{{subject}}</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f3ef;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1f2328;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f3ef;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background-color:#ffffff;border-radius:10px;overflow:hidden;border:1px solid #e6e3dc;">
          <tr>
            <td style="background-color:{{accentColor}};padding:24px 32px;color:#ffffff;">
              {{logoHtml}}
              <div style="font-size:20px;font-weight:600;letter-spacing:0.01em;">{{galleryTitle}}</div>
            </td>
          </tr>
          <tr>
            <td style="padding:32px;font-size:15px;line-height:1.6;color:#1f2328;">
              {{content}}
            </td>
          </tr>
          <tr>
            <td style="padding:20px 32px;background-color:#faf9f6;border-top:1px solid #ece9e2;font-size:12px;line-height:1.5;color:#6b7280;">
              <div>{{galleryTitle}} · {{galleryAddress}}</div>
              <div style="margin-top:4px;">{{footerLinksHtml}}</div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

const DEFAULT_MASTER_LAYOUT_DE = DEFAULT_MASTER_LAYOUT_EN.replace('<html lang="en">', '<html lang="de">');

export const EMAIL_TEMPLATE_REGISTRY: Record<EmailTemplateKey, EmailTemplateDefinition> = {
  master_layout: {
    key: 'master_layout',
    placeholders: ['subject', 'galleryTitle', 'accentColor', 'logoHtml', 'content', 'galleryAddress', 'footerLinksHtml'],
    sampleData: {
      subject: 'Sample Email Preview',
      galleryTitle: 'Atelier Modern Gallery',
      accentColor: '#1f2937',
      logoHtml: '',
      content: '<h2 style="margin-top:0;">Preview Heading</h2><p>This is how your gallery emails will look across desktop and mobile clients.</p>',
      galleryAddress: 'Musterstraße 12, 10115 Berlin',
      footerLinksHtml: '<a href="https://example.com" style="color:#6b7280;">Website</a>',
    },
    defaults: {
      en: { subject: 'Master Layout', bodyHtml: DEFAULT_MASTER_LAYOUT_EN },
      de: { subject: 'Master-Layout', bodyHtml: DEFAULT_MASTER_LAYOUT_DE },
    },
  },
  artist_invite: {
    key: 'artist_invite',
    placeholders: ['artistName', 'galleryTitle', 'inviteUrl', 'expiresInDays'],
    sampleData: {
      artistName: 'Clara Lindner',
      galleryTitle: 'Atelier Modern Gallery',
      inviteUrl: 'https://gallery.example.com/artist/invite?token=sample-token',
      expiresInDays: '7',
    },
    defaults: {
      en: {
        subject: 'Invitation to the {{galleryTitle}} Artist Portal',
        bodyHtml: `<h2 style="margin-top:0;">Welcome, {{artistName}}!</h2>
<p>You have been invited to the <strong>{{galleryTitle}}</strong> Artist Portal. You can update your artist profile, upload new artworks, and preview your exhibitions in 3D.</p>
<p style="margin:24px 0;"><a href="{{inviteUrl}}" style="display:inline-block;padding:12px 24px;background-color:#1f2937;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:600;">Activate Artist Account</a></p>
<p style="font-size:13px;color:#6b7280;">This invitation link is valid for {{expiresInDays}} days. If the button does not work, copy this URL into your browser:<br />{{inviteUrl}}</p>`,
      },
      de: {
        subject: 'Einladung ins Künstlerportal von {{galleryTitle}}',
        bodyHtml: `<h2 style="margin-top:0;">Willkommen, {{artistName}}!</h2>
<p>Sie wurden in das Künstlerportal von <strong>{{galleryTitle}}</strong> eingeladen. Dort können Sie Ihr Künstlerprofil pflegen, neue Werke hochladen und Ihre Ausstellungen in 3D vorab ansehen.</p>
<p style="margin:24px 0;"><a href="{{inviteUrl}}" style="display:inline-block;padding:12px 24px;background-color:#1f2937;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:600;">Künstlerkonto aktivieren</a></p>
<p style="font-size:13px;color:#6b7280;">Dieser Einladungslink ist {{expiresInDays}} Tage gültig. Falls der Button nicht funktioniert, kopieren Sie diese URL in Ihren Browser:<br />{{inviteUrl}}</p>`,
      },
    },
  },
  staff_invite: {
    key: 'staff_invite',
    placeholders: ['staffName', 'galleryTitle', 'inviteUrl', 'expiresInDays'],
    sampleData: {
      staffName: 'Jonas Weber',
      galleryTitle: 'Atelier Modern Gallery',
      inviteUrl: 'https://gallery.example.com/backoffice/invite?token=sample-token',
      expiresInDays: '7',
    },
    defaults: {
      en: {
        subject: 'Invitation to the {{galleryTitle}} Backoffice',
        bodyHtml: `<h2 style="margin-top:0;">Hello {{staffName}},</h2>
<p>You have been invited as a team member to the <strong>{{galleryTitle}}</strong> Backoffice.</p>
<p style="margin:24px 0;"><a href="{{inviteUrl}}" style="display:inline-block;padding:12px 24px;background-color:#1f2937;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:600;">Activate Backoffice Account</a></p>
<p style="font-size:13px;color:#6b7280;">This invitation link is valid for {{expiresInDays}} days.</p>`,
      },
      de: {
        subject: 'Einladung ins Backoffice von {{galleryTitle}}',
        bodyHtml: `<h2 style="margin-top:0;">Hallo {{staffName}},</h2>
<p>Sie wurden als Mitarbeiter in das Backoffice von <strong>{{galleryTitle}}</strong> eingeladen.</p>
<p style="margin:24px 0;"><a href="{{inviteUrl}}" style="display:inline-block;padding:12px 24px;background-color:#1f2937;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:600;">Backoffice-Konto aktivieren</a></p>
<p style="font-size:13px;color:#6b7280;">Dieser Einladungslink ist {{expiresInDays}} Tage gültig.</p>`,
      },
    },
  },
  magic_link: {
    key: 'magic_link',
    placeholders: ['userName', 'galleryTitle', 'loginUrl', 'expiresInMinutes'],
    sampleData: {
      userName: 'Clara Lindner',
      galleryTitle: 'Atelier Modern Gallery',
      loginUrl: 'https://gallery.example.com/api/auth/magic-link/verify?token=sample-token',
      expiresInMinutes: '15',
    },
    defaults: {
      en: {
        subject: 'Your sign-in link for {{galleryTitle}}',
        bodyHtml: `<h2 style="margin-top:0;">Sign in to {{galleryTitle}}</h2>
<p>Hello {{userName}}, click the button below to sign in securely without a password.</p>
<p style="margin:24px 0;"><a href="{{loginUrl}}" style="display:inline-block;padding:12px 24px;background-color:#1f2937;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:600;">Sign In Now</a></p>
<p style="font-size:13px;color:#6b7280;">This link expires in {{expiresInMinutes}} minutes and can only be used once. If you did not request this email, you can safely ignore it.</p>`,
      },
      de: {
        subject: 'Ihr Anmelde-Link für {{galleryTitle}}',
        bodyHtml: `<h2 style="margin-top:0;">Anmeldung bei {{galleryTitle}}</h2>
<p>Hallo {{userName}}, klicken Sie auf den folgenden Button, um sich sicher ohne Passwort anzumelden.</p>
<p style="margin:24px 0;"><a href="{{loginUrl}}" style="display:inline-block;padding:12px 24px;background-color:#1f2937;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:600;">Jetzt anmelden</a></p>
<p style="font-size:13px;color:#6b7280;">Dieser Link ist {{expiresInMinutes}} Minuten gültig und kann nur einmal verwendet werden. Falls Sie diese Anmeldung nicht angefordert haben, können Sie diese E-Mail ignorieren.</p>`,
      },
    },
  },
  inquiry_notification: {
    key: 'inquiry_notification',
    placeholders: ['artworkTitle', 'visitorName', 'visitorEmail', 'visitorPhone', 'message', 'galleryTitle'],
    sampleData: {
      artworkTitle: 'Sunset over Elbe',
      visitorName: 'Anna Schmidt',
      visitorEmail: 'anna@example.com',
      visitorPhone: '+49 170 1234567',
      message: 'Is this painting still available for purchase?',
      galleryTitle: 'Atelier Modern Gallery',
    },
    defaults: {
      en: {
        subject: 'New inquiry for “{{artworkTitle}}”',
        bodyHtml: `<h2 style="margin-top:0;">New Visitor Inquiry</h2>
<p><strong>Artwork:</strong> {{artworkTitle}}<br />
<strong>From:</strong> {{visitorName}} ({{visitorEmail}}) {{visitorPhone}}</p>
<blockquote style="margin:16px 0;padding:12px 16px;background-color:#f9fafb;border-left:3px solid #1f2937;">{{message}}</blockquote>`,
      },
      de: {
        subject: 'Neue Anfrage zu „{{artworkTitle}}“',
        bodyHtml: `<h2 style="margin-top:0;">Neue Besucheranfrage</h2>
<p><strong>Werk:</strong> {{artworkTitle}}<br />
<strong>Von:</strong> {{visitorName}} ({{visitorEmail}}) {{visitorPhone}}</p>
<blockquote style="margin:16px 0;padding:12px 16px;background-color:#f9fafb;border-left:3px solid #1f2937;">{{message}}</blockquote>`,
      },
    },
  },
  inquiry_confirmation: {
    key: 'inquiry_confirmation',
    placeholders: ['artworkTitle', 'visitorName', 'galleryTitle'],
    sampleData: {
      artworkTitle: 'Sunset over Elbe',
      visitorName: 'Anna Schmidt',
      galleryTitle: 'Atelier Modern Gallery',
    },
    defaults: {
      en: {
        subject: 'We received your inquiry for “{{artworkTitle}}”',
        bodyHtml: `<h2 style="margin-top:0;">Thank you, {{visitorName}}</h2>
<p>We have received your inquiry regarding <strong>{{artworkTitle}}</strong> at {{galleryTitle}} and will get back to you shortly.</p>`,
      },
      de: {
        subject: 'Wir haben Ihre Anfrage zu „{{artworkTitle}}“ erhalten',
        bodyHtml: `<h2 style="margin-top:0;">Vielen Dank, {{visitorName}}</h2>
<p>Wir haben Ihre Anfrage zu <strong>{{artworkTitle}}</strong> bei {{galleryTitle}} erhalten und melden uns zeitnah bei Ihnen.</p>`,
      },
    },
  },
  newsletter_confirm: {
    key: 'newsletter_confirm',
    placeholders: ['url', 'galleryTitle'],
    sampleData: {
      url: 'https://gallery.example.com/api/public/newsletter/confirm?token=sample',
      galleryTitle: 'Atelier Modern Gallery',
    },
    defaults: {
      en: {
        subject: 'Please confirm your {{galleryTitle}} subscription',
        bodyHtml: `<h2 style="margin-top:0;">Confirm your newsletter subscription</h2>
<p>Click the button below to confirm your subscription to updates and new 3D exhibitions at <strong>{{galleryTitle}}</strong>.</p>
<p style="margin:24px 0;"><a href="{{url}}" style="display:inline-block;padding:12px 24px;background-color:#1f2937;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:600;">Confirm Subscription</a></p>`,
      },
      de: {
        subject: 'Bitte bestätigen Sie Ihre Anmeldung bei {{galleryTitle}}',
        bodyHtml: `<h2 style="margin-top:0;">Newsletter-Anmeldung bestätigen</h2>
<p>Klicken Sie auf den Button, um Ihre Anmeldung für Neuigkeiten und neue 3D-Ausstellungen von <strong>{{galleryTitle}}</strong> zu bestätigen.</p>
<p style="margin:24px 0;"><a href="{{url}}" style="display:inline-block;padding:12px 24px;background-color:#1f2937;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:600;">Anmeldung bestätigen</a></p>`,
      },
    },
  },
  call_for_works: {
    key: 'call_for_works',
    placeholders: ['artistName', 'exhibitionTitle', 'galleryTitle', 'deadline', 'maxWorks', 'message', 'portalUrl'],
    sampleData: {
      artistName: 'Clara Lindner',
      exhibitionTitle: 'Autumn Salon 2026',
      galleryTitle: 'Atelier Modern Gallery',
      deadline: '2026-10-15',
      maxWorks: '5',
      message: 'We would love to feature your recent oil paintings in our upcoming group exhibition.',
      portalUrl: 'https://gallery.example.com/artist/',
    },
    defaults: {
      en: {
        subject: 'Call for Works: {{exhibitionTitle}} at {{galleryTitle}}',
        bodyHtml: `<h2 style="margin-top:0;">Call for Works: {{exhibitionTitle}}</h2>
<p>Dear {{artistName}}, <strong>{{galleryTitle}}</strong> invites you to submit artworks for the upcoming exhibition <strong>{{exhibitionTitle}}</strong>.</p>
<p>{{message}}</p>
<p><strong>Deadline:</strong> {{deadline}} · <strong>Max. works:</strong> {{maxWorks}}</p>
<p style="margin:24px 0;"><a href="{{portalUrl}}" style="display:inline-block;padding:12px 24px;background-color:#1f2937;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:600;">Open Artist Portal</a></p>`,
      },
      de: {
        subject: 'Werk-Anfrage: {{exhibitionTitle}} bei {{galleryTitle}}',
        bodyHtml: `<h2 style="margin-top:0;">Werk-Anfrage: {{exhibitionTitle}}</h2>
<p>Liebe/r {{artistName}}, <strong>{{galleryTitle}}</strong> lädt Sie herzlich ein, Werke für die kommende Ausstellung <strong>{{exhibitionTitle}}</strong> einzureichen.</p>
<p>{{message}}</p>
<p><strong>Einreichungsfrist:</strong> {{deadline}} · <strong>Max. Werke:</strong> {{maxWorks}}</p>
<p style="margin:24px 0;"><a href="{{portalUrl}}" style="display:inline-block;padding:12px 24px;background-color:#1f2937;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:600;">Künstlerportal öffnen</a></p>`,
      },
    },
  },
  order_confirmation: {
    key: 'order_confirmation',
    placeholders: ['buyerName', 'saleNumber', 'artworkTitle', 'artistName', 'totalFormatted', 'galleryTitle'],
    sampleData: {
      buyerName: 'Clara Collector',
      saleNumber: '2026-0042',
      artworkTitle: 'Horizon No. 7',
      artistName: 'Elena Vance',
      totalFormatted: '€1,120.00',
      galleryTitle: 'Atelier Modern Gallery',
    },
    defaults: {
      en: {
        subject: 'Order confirmation #{{saleNumber}} — {{artworkTitle}}',
        bodyHtml: `<h2 style="margin-top:0;">Thank you for your purchase, {{buyerName}}!</h2>
<p>We have received your payment for <strong>{{artworkTitle}}</strong> by {{artistName}} at <strong>{{galleryTitle}}</strong>.</p>
<p><strong>Order Reference:</strong> {{saleNumber}}<br /><strong>Total Paid:</strong> {{totalFormatted}}</p>
<p>Our gallery team will follow up shortly with insured shipping or pickup details.</p>`,
      },
      de: {
        subject: 'Bestellbestätigung Nr. {{saleNumber}} — {{artworkTitle}}',
        bodyHtml: `<h2 style="margin-top:0;">Vielen Dank für Ihren Kauf, {{buyerName}}!</h2>
<p>Wir haben Ihre Zahlung für <strong>{{artworkTitle}}</strong> von {{artistName}} bei <strong>{{galleryTitle}}</strong> erhalten.</p>
<p><strong>Bestellnummer:</strong> {{saleNumber}}<br /><strong>Gezahlter Gesamtbetrag:</strong> {{totalFormatted}}</p>
<p>Unser Galerieteam meldet sich in Kürze mit den Details zum versicherten Versand oder zur Abholung.</p>`,
      },
    },
  },
};

export const ALL_EMAIL_TEMPLATE_KEYS = Object.keys(EMAIL_TEMPLATE_REGISTRY) as EmailTemplateKey[];

export function escapeEmailHtml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Safely interpolates `{{placeholder}}` tokens in an email string.
 * Keys listed in `rawKeys` are inserted unescaped (used only for trusted inner HTML like `content`, `logoHtml`, `footerLinksHtml`).
 */
export function interpolateTemplate(
  template: string,
  variables: Record<string, string>,
  rawKeys: ReadonlySet<string> = new Set(),
): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key: string) => {
    const val = variables[key];
    if (val === undefined) return '';
    return rawKeys.has(key) ? val : escapeEmailHtml(val);
  });
}

/**
 * Converts HTML email body into a clean plain-text alternative.
 */
export function htmlToPlainText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h1|h2|h3|h4|li|tr|blockquote)>/gi, '\n\n')
    .replace(/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, '$2 ($1)')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
