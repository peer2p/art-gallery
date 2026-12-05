import { describe, expect, it } from 'vitest';
import { createGuestbookEntrySchema } from '@art-gallery/shared';
import { resolveInitialGuestbookStatus } from './guestbook.js';

describe('Guestbook route helpers & validation', () => {
  it('resolves initial moderation status correctly', () => {
    expect(resolveInitialGuestbookStatus(undefined)).toBe('approved');
    expect(resolveInitialGuestbookStatus('auto_approve')).toBe('approved');
    expect(resolveInitialGuestbookStatus('require_approval')).toBe('pending');
  });

  it('validates guestbook submissions and rejects honeypot spam', () => {
    const valid = createGuestbookEntrySchema.safeParse({
      authorName: 'Clara',
      authorLocation: 'Berlin',
      message: 'Wonderful curation and lighting!',
    });
    expect(valid.success).toBe(true);

    const spam = createGuestbookEntrySchema.safeParse({
      authorName: 'Bot',
      message: 'Buy links',
      honeypot: 'http://spam.example',
    });
    expect(spam.success).toBe(false);
  });
});
