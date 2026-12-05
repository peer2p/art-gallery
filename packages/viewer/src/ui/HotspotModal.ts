import {
  renderIcon,
  sanitizeHtml,
  type DecorationHotspotConfig,
  type ExhibitionThemeConfig,
  type Translator,
} from '@art-gallery/shared';
import { applyExhibitionTheme, enableDialogLightDismissFallback } from './dialogUtils.js';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export class HotspotModal {
  private readonly dialog: HTMLDialogElement;

  constructor(
    private readonly apiBase: string,
    private readonly t: Translator,
    theme?: ExhibitionThemeConfig,
  ) {
    this.dialog = document.createElement('dialog');
    this.dialog.className = 'ag-share-dialog ag-hotspot-dialog';
    this.dialog.setAttribute('closedby', 'any');
    enableDialogLightDismissFallback(this.dialog);
    if (theme) {
      applyExhibitionTheme(this.dialog, theme);
    }
    document.body.appendChild(this.dialog);
  }

  open(hotspot: DecorationHotspotConfig): void {
    const title = hotspot.title?.trim() || '';
    const rawBody = hotspot.bodyHtml || hotspot.bodyMarkdown || '';
    const bodyHtml = rawBody ? sanitizeHtml(rawBody) : '';
    const linkUrl = hotspot.linkUrl?.trim() || '';
    const linkLabel = hotspot.linkLabel?.trim() || this.t('viewer.hotspotOpenLink');
    const mediaUrl = hotspot.mediaAssetId ? `${this.apiBase}/api/assets/${hotspot.mediaAssetId}/file` : '';

    this.dialog.innerHTML = `
      <div class="ag-share-shell">
        <div class="ag-share-header">
          <h2>${escapeHtml(title)}</h2>
          <button type="button" class="ag-icon-btn" data-hotspot-close aria-label="${escapeHtml(this.t('common.close'))}">
            ${renderIcon('x', { size: 16 })}
          </button>
        </div>
        ${mediaUrl ? `<img class="ag-hotspot-media" src="${escapeHtml(mediaUrl)}" alt="${escapeHtml(title)}" />` : ''}
        ${bodyHtml ? `<div class="ag-prose ag-hotspot-body">${bodyHtml}</div>` : ''}
        ${
          linkUrl
            ? `<div class="ag-hotspot-actions">
                <a class="ag-btn ag-btn--accent" href="${escapeHtml(linkUrl)}" target="_blank" rel="noopener noreferrer">
                  ${renderIcon('external-link', { size: 15 })} ${escapeHtml(linkLabel)}
                </a>
              </div>`
            : ''
        }
      </div>
    `;

    this.dialog.querySelector('[data-hotspot-close]')?.addEventListener('click', () => this.dialog.close());
    this.dialog.showModal();
  }

  dispose(): void {
    if (this.dialog.open) this.dialog.close();
    this.dialog.remove();
  }
}
