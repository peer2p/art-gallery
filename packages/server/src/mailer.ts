import { createTranslator, resolveLocale } from '@art-gallery/shared';

export interface EmailMessage {
  subject: string;
  text: string;
}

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
