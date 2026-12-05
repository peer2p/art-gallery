import QRCode from 'qrcode';
import { renderIcon, type ExhibitionThemeConfig, type Translator } from '@art-gallery/shared';
import { applyExhibitionTheme, enableDialogLightDismissFallback } from './dialogUtils.js';

export interface ShareUrls {
  email: string;
  whatsapp: string;
  linkedin: string;
  x: string;
}

export function buildShareUrls(url: string, title: string): ShareUrls {
  const encodedUrl = encodeURIComponent(url);
  const encodedTitle = encodeURIComponent(title);
  const combined = encodeURIComponent(`${title} — ${url}`);
  return {
    email: `mailto:?subject=${encodedTitle}&body=${combined}`,
    whatsapp: `https://wa.me/?text=${combined}`,
    linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}`,
    x: `https://twitter.com/intent/tweet?text=${encodedTitle}&url=${encodedUrl}`,
  };
}

export function buildArtworkDeepLink(origin: string, exhibitionSlug: string, artworkSlug: string): string {
  const base = origin.replace(/\/+$/, '');
  return `${base}/${encodeURIComponent(exhibitionSlug)}?artwork=${encodeURIComponent(artworkSlug)}`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export class ShareDialog {
  private readonly dialog: HTMLDialogElement;

  constructor(
    private readonly t: Translator,
    theme?: ExhibitionThemeConfig,
  ) {
    this.dialog = document.createElement('dialog');
    this.dialog.className = 'ag-share-dialog';
    this.dialog.setAttribute('closedby', 'any');
    enableDialogLightDismissFallback(this.dialog);
    if (theme) {
      applyExhibitionTheme(this.dialog, theme);
    }
    document.body.appendChild(this.dialog);
  }

  async open(url: string, title: string): Promise<void> {
    const shareUrls = buildShareUrls(url, title);
    let qrSvg = '';
    try {
      qrSvg = await QRCode.toString(url, { type: 'svg', margin: 1, width: 180 });
    } catch {
      qrSvg = '';
    }

    const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

    this.dialog.innerHTML = `
      <div class="ag-share-shell">
        <div class="ag-share-header">
          <h2>${escapeHtml(this.t('viewer.shareTitle', { title }))}</h2>
          <button type="button" class="ag-icon-btn" data-share-close aria-label="${escapeHtml(this.t('common.close'))}" title="${escapeHtml(this.t('common.close'))}">
            ${renderIcon('x', { size: 16 })}
          </button>
        </div>
        <div class="ag-share-url-row">
          <input type="text" readonly value="${escapeHtml(url)}" data-share-url-input />
          <button type="button" class="ag-btn ag-btn--accent" data-share-copy>
            ${renderIcon('copy', { size: 15 })} <span>${escapeHtml(this.t('viewer.shareCopyLink'))}</span>
          </button>
        </div>
        <div class="ag-share-buttons">
          ${
            canNativeShare
              ? `<button type="button" class="ag-btn ag-btn--secondary" data-share-native>${renderIcon('share-2', { size: 15 })} ${escapeHtml(this.t('viewer.shareNative'))}</button>`
              : ''
          }
          <a class="ag-btn ag-btn--secondary" href="${escapeHtml(shareUrls.email)}">${renderIcon('mail', { size: 15 })} ${escapeHtml(this.t('viewer.shareEmail'))}</a>
          <a class="ag-btn ag-btn--secondary" href="${escapeHtml(shareUrls.whatsapp)}" target="_blank" rel="noopener noreferrer">${escapeHtml(this.t('viewer.shareWhatsapp'))}</a>
          <a class="ag-btn ag-btn--secondary" href="${escapeHtml(shareUrls.linkedin)}" target="_blank" rel="noopener noreferrer">${escapeHtml(this.t('viewer.shareLinkedin'))}</a>
          <a class="ag-btn ag-btn--secondary" href="${escapeHtml(shareUrls.x)}" target="_blank" rel="noopener noreferrer">${escapeHtml(this.t('viewer.shareX'))}</a>
        </div>
        ${
          qrSvg
            ? `<div class="ag-share-qr">
                <div class="ag-share-qr-box">${qrSvg}</div>
                <p class="ag-share-qr-hint">${escapeHtml(this.t('viewer.shareQrHint'))}</p>
              </div>`
            : ''
        }
      </div>
    `;

    this.dialog.querySelector('[data-share-close]')?.addEventListener('click', () => this.dialog.close());

    const copyBtn = this.dialog.querySelector<HTMLButtonElement>('[data-share-copy]');
    copyBtn?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(url);
      } catch {
        const input = this.dialog.querySelector<HTMLInputElement>('[data-share-url-input]');
        input?.select();
        document.execCommand?.('copy');
      }
      const label = copyBtn.querySelector('span');
      if (label) {
        label.textContent = this.t('viewer.shareCopied');
        setTimeout(() => {
          label.textContent = this.t('viewer.shareCopyLink');
        }, 2000);
      }
    });

    this.dialog.querySelector('[data-share-native]')?.addEventListener('click', async () => {
      try {
        await navigator.share({ title, url });
      } catch {
        // User cancelled native share sheet
      }
    });

    this.dialog.showModal();
  }

  dispose(): void {
    if (this.dialog.open) this.dialog.close();
    this.dialog.remove();
  }
}
