import type { Translator } from '@art-gallery/shared';

function escapeHtml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export const EXHIBITION_SUBTITLE_MAX_LENGTH = 300;

export function renderExhibitionSubtitleField(subtitle: unknown, t: Translator): string {
  return `<div class="bo-field"><label>${escapeHtml(t('backoffice.exhibitions.subtitle'))}</label><input name="subtitle" maxlength="${EXHIBITION_SUBTITLE_MAX_LENGTH}" value="${escapeHtml(String(subtitle ?? ''))}" /></div>`;
}

export function extractExhibitionSubtitleFromFormData(fd: FormData): string {
  const raw = fd.get('subtitle');
  return typeof raw === 'string' ? raw.trim() : '';
}
