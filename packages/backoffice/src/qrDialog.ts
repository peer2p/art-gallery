import QRCode from 'qrcode';
import { renderIcon, type Translator } from '@art-gallery/shared';

export interface QrCodeDialogOptions {
  url: string;
  title: string;
  filenameBase: string;
  t: Translator;
}

export function sanitizeQrFilename(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'qr-code'
  );
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function triggerDownload(href: string, filename: string): void {
  const link = document.createElement('a');
  link.href = href;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

export async function openQrCodeDialog(options: QrCodeDialogOptions): Promise<void> {
  const { url, title, filenameBase, t } = options;
  const svg = await QRCode.toString(url, { type: 'svg', margin: 2, width: 260 });
  const pngDataUrl = await QRCode.toDataURL(url, {
    margin: 2,
    width: 1024,
    errorCorrectionLevel: 'M',
  });
  const safeName = sanitizeQrFilename(filenameBase);

  const dialog = document.createElement('dialog');
  dialog.className = 'bo-material-dialog';
  dialog.setAttribute('closedby', 'any');
  dialog.innerHTML = `
    <div class="bo-material-form">
      <div class="bo-material-header">
        <h2>${renderIcon('qr-code', { size: 18 })} ${escapeHtml(t('backoffice.qr.title', { title }))}</h2>
        <button type="button" class="bo-btn bo-btn--secondary" data-qr-close>${escapeHtml(t('common.close'))}</button>
      </div>
      <div class="bo-material-body" style="align-items:center;">
      <div class="bo-qr-preview" style="background:#fff;padding:12px;border-radius:10px;border:1px solid rgba(0,0,0,0.1);">${svg}</div>
      <div style="display:flex;gap:8px;width:100%;max-width:420px;">
        <input type="text" readonly value="${escapeHtml(url)}" style="flex:1;padding:6px 10px;border-radius:6px;border:1px solid #d4d4d8;font-size:13px;" data-qr-url />
        <button type="button" class="bo-btn bo-btn--secondary" data-qr-copy>
          ${renderIcon('copy', { size: 14 })} <span>${escapeHtml(t('backoffice.qr.copyUrl'))}</span>
        </button>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:10px;justify-content:center;">
        <button type="button" class="bo-btn bo-btn--primary" data-qr-png>
          ${renderIcon('download', { size: 15 })} ${escapeHtml(t('backoffice.qr.downloadPng'))}
        </button>
        <button type="button" class="bo-btn bo-btn--secondary" data-qr-svg>
          ${renderIcon('download', { size: 15 })} ${escapeHtml(t('backoffice.qr.downloadSvg'))}
        </button>
      </div>
      </div>
    </div>
  `;

  dialog.addEventListener('close', () => dialog.remove());
  dialog.querySelector('[data-qr-close]')?.addEventListener('click', () => dialog.close());
  dialog.querySelector('[data-qr-png]')?.addEventListener('click', () => {
    triggerDownload(pngDataUrl, `${safeName}-qr.png`);
  });
  dialog.querySelector('[data-qr-svg]')?.addEventListener('click', () => {
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const blobUrl = URL.createObjectURL(blob);
    triggerDownload(blobUrl, `${safeName}-qr.svg`);
    setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
  });

  const copyBtn = dialog.querySelector<HTMLButtonElement>('[data-qr-copy]');
  copyBtn?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      dialog.querySelector<HTMLInputElement>('[data-qr-url]')?.select();
    }
    const span = copyBtn.querySelector('span');
    if (span) {
      span.textContent = t('backoffice.qr.copied');
      setTimeout(() => {
        span.textContent = t('backoffice.qr.copyUrl');
      }, 2000);
    }
  });

  document.body.appendChild(dialog);
  dialog.showModal();
}
