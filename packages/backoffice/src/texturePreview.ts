import { renderEntityIcon, renderPropertyIcon, type SupportedLocale, type Translator } from '@art-gallery/shared';
import type { ApiEntity } from './api.js';
import { getTextureDisplayName } from './materialDialog.js';

function escapeHtml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Formats a byte size into a human-readable localized KB/MB string.
 */
export function formatTextureFileSize(sizeBytes: unknown, locale: SupportedLocale): string {
  const bytes = Number(sizeBytes);
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  const nf = new Intl.NumberFormat(locale === 'de' ? 'de-DE' : 'en-US', {
    maximumFractionDigits: 1,
  });
  if (bytes >= 1024 * 1024) {
    return `${nf.format(bytes / (1024 * 1024))} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/**
 * Renders the right-side preview card for a selected texture in the Texture Library,
 * matching the artwork detail preview layout with full-size image preview and technical metrics.
 */
export function renderTexturePreviewCard(
  texture: ApiEntity,
  t: Translator,
  locale: SupportedLocale,
): string {
  const displayName = getTextureDisplayName(texture);
  const assetUrl =
    typeof texture.url === 'string' && texture.url
      ? texture.url
      : texture.id
        ? `/api/assets/${encodeURIComponent(String(texture.id))}/file`
        : '';
  const widthPx = typeof texture.widthPx === 'number' && texture.widthPx > 0 ? texture.widthPx : null;
  const heightPx = typeof texture.heightPx === 'number' && texture.heightPx > 0 ? texture.heightPx : null;
  const resolutionText =
    widthPx && heightPx ? `${widthPx} × ${heightPx} px` : t('common.none');
  const fileSizeText = formatTextureFileSize(texture.sizeBytes, locale);
  const mimeTypeText =
    typeof texture.mimeType === 'string' && texture.mimeType.trim()
      ? texture.mimeType.trim()
      : t('common.none');
  const filenameText =
    typeof texture.originalFilename === 'string' && texture.originalFilename.trim()
      ? texture.originalFilename.trim()
      : t('common.none');

  let createdText = t('common.none');
  if (typeof texture.createdAt === 'string' && texture.createdAt) {
    const parsed = new Date(texture.createdAt);
    if (!Number.isNaN(parsed.getTime())) {
      createdText = new Intl.DateTimeFormat(locale === 'de' ? 'de-DE' : 'en-US', {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(parsed);
    }
  }

  return `
    <aside class="bo-card bo-preview-card">
      <div class="bo-card-header">
        <h2 class="bo-heading-icon">${renderEntityIcon('textures', { size: 18 })} ${escapeHtml(t('backoffice.textures.previewTitle'))}</h2>
      </div>
      <div class="bo-preview-media" data-preview-media-static>
        ${
          assetUrl
            ? `<img src="${escapeHtml(assetUrl)}" alt="${escapeHtml(displayName)}" data-texture-preview-img />`
            : `<div class="bo-preview-placeholder">${escapeHtml(t('backoffice.artworks.previewNoImage'))}</div>`
        }
      </div>
      <h3>${escapeHtml(displayName)}</h3>
      <dl class="bo-preview-meta">
        <div><dt class="bo-dt-icon">${renderPropertyIcon('dimensions')} ${escapeHtml(t('backoffice.textures.previewResolution'))}</dt><dd data-texture-preview-resolution>${escapeHtml(resolutionText)}</dd></div>
        <div><dt class="bo-dt-icon">${renderPropertyIcon('sizeBytes')} ${escapeHtml(t('backoffice.textures.previewFileSize'))}</dt><dd>${escapeHtml(fileSizeText)}</dd></div>
        <div><dt class="bo-dt-icon">${renderPropertyIcon('type')} ${escapeHtml(t('backoffice.textures.previewFormat'))}</dt><dd>${escapeHtml(mimeTypeText)}</dd></div>
        <div><dt class="bo-dt-icon">${renderPropertyIcon('filename')} ${escapeHtml(t('columns.filename'))}</dt><dd><span class="bo-filename-ellipsis" title="${escapeHtml(filenameText)}">${escapeHtml(filenameText)}</span></dd></div>
        <div><dt class="bo-dt-icon">${renderPropertyIcon('createdAt')} ${escapeHtml(t('backoffice.textures.previewCreated'))}</dt><dd>${escapeHtml(createdText)}</dd></div>
      </dl>
    </aside>
  `;
}
