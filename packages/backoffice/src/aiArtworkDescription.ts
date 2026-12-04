import {
  renderIcon,
  type GenerateArtworkDescriptionInput,
  type SupportedLocale,
  type Translator,
} from '@art-gallery/shared';
import { setButtonBusy } from './activityIndicator.js';
import { setHtmlEditorValue } from './htmlEditor.js';

function escapeHtml(input: string): string {
  return String(input ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function renderGenerateDescriptionButton(t: Translator, options?: { hidden?: boolean }): string {
  const hiddenAttr = options?.hidden ? ' hidden' : '';
  return `<button type="button" class="bo-btn bo-btn--secondary bo-btn--sm" data-ai-generate-description${hiddenAttr}>${renderIcon('sparkles', { size: 13 })} <span data-ai-generate-label>${escapeHtml(t('ai.generateDescription'))}</span></button>`;
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });
}

function parseOptionalPositiveNumber(raw: FormDataEntryValue | null): number | null {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export interface BindGenerateArtworkDescriptionOptions {
  form: HTMLFormElement;
  artworkId?: string | null;
  primaryAssetId?: string | null;
  artistId?: string | null;
  locale: SupportedLocale;
  t: Translator;
  checkConfigured?: () => Promise<boolean>;
  generate: (
    payload: GenerateArtworkDescriptionInput,
  ) => Promise<{ description: string; model: string; usedImage: boolean }>;
  onSuccess?: (message: string) => void;
  onError?: (message: string) => void;
}

export function bindGenerateArtworkDescriptionButton(options: BindGenerateArtworkDescriptionOptions): void {
  const btn = options.form.querySelector<HTMLButtonElement>('[data-ai-generate-description]');
  if (!btn) return;

  if (options.checkConfigured) {
    btn.hidden = true;
    void options
      .checkConfigured()
      .then((configured) => {
        btn.hidden = !configured;
      })
      .catch(() => {
        btn.hidden = true;
      });
  }

  btn.addEventListener('click', async () => {
    if (btn.disabled) return;
    const textarea = options.form.querySelector<HTMLTextAreaElement>('textarea[name="description"]');
    if (!textarea) return;

    const restoreBtn = setButtonBusy(btn, options.t('ai.generatingDescription'));

    try {
      const fd = new FormData(options.form);
      const fileInput = options.form.querySelector<HTMLInputElement>('input[name="assetFile"]');
      const selectedFile = fileInput?.files?.[0] ?? null;

      let imageDataUrl: string | null = null;
      if (selectedFile && selectedFile.type.startsWith('image/')) {
        imageDataUrl = await readFileAsDataUrl(selectedFile);
      }

      const priceEurRaw = String(fd.get('priceEur') ?? '').trim();
      const priceEurNum = priceEurRaw ? Number(priceEurRaw) : NaN;
      const priceCents =
        Number.isFinite(priceEurNum) && priceEurNum >= 0 ? Math.round(priceEurNum * 100) : null;

      const kindRaw = String(fd.get('kind') ?? '');
      const kind: 'painting' | 'sculpture' | '' =
        kindRaw === 'painting' || kindRaw === 'sculpture' ? kindRaw : '';

      const formArtistId = String(fd.get('artistId') ?? '').trim() || null;

      const payload: GenerateArtworkDescriptionInput = {
        artworkId: options.artworkId ?? null,
        artistId: formArtistId ?? options.artistId ?? null,
        primaryAssetId: options.primaryAssetId ?? null,
        imageDataUrl,
        locale: options.locale,
        title: String(fd.get('title') ?? '').trim(),
        kind,
        medium: String(fd.get('medium') ?? '').trim() || null,
        year: String(fd.get('year') ?? '').trim() || null,
        workNumber: String(fd.get('workNumber') ?? '').trim() || null,
        widthCm: parseOptionalPositiveNumber(fd.get('widthCm')),
        heightCm: parseOptionalPositiveNumber(fd.get('heightCm')),
        depthCm: parseOptionalPositiveNumber(fd.get('depthCm')),
        editionSize: parseOptionalPositiveNumber(fd.get('editionSize')),
        saleStatus: String(fd.get('saleStatus') ?? '').trim() || null,
        priceCents,
        currency: 'EUR',
        canvasColor: String(fd.get('canvasColor') ?? '').trim() || null,
        existingDescription: textarea.value.trim() || null,
      };

      const res = await options.generate(payload);
      if (!setHtmlEditorValue(options.form, 'description', res.description)) {
        textarea.value = res.description;
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
        textarea.focus();
      }
      options.onSuccess?.(options.t('ai.descriptionGenerated'));
    } catch (err) {
      let errMsg = err instanceof Error ? err.message : String(err);
      try {
        const parsed = JSON.parse(errMsg) as { error?: string };
        if (parsed?.error) errMsg = parsed.error;
      } catch {
        // Keep raw message
      }
      options.onError?.(options.t('ai.descriptionGenerateFailed', { error: errMsg }));
    } finally {
      restoreBtn();
    }
  });
}
