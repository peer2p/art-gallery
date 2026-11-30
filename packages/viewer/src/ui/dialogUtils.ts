import type { ExhibitionThemeConfig, SupportedLocale, Translator } from '@art-gallery/shared';

/**
 * Safari fallback for <dialog closedby="any"> light-dismiss behavior.
 */
export function enableDialogLightDismissFallback(dialog: HTMLDialogElement): void {
  if ('closedBy' in HTMLDialogElement.prototype) return;

  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    const inside =
      rect.top <= event.clientY &&
      event.clientY <= rect.top + rect.height &&
      rect.left <= event.clientX &&
      event.clientX <= rect.left + rect.width;
    if (!inside) {
      dialog.close();
    }
  });
}

export function applyExhibitionTheme(target: HTMLElement, theme: ExhibitionThemeConfig): void {
  target.style.setProperty('--ag-primary', theme.primaryColor);
  target.style.setProperty('--ag-accent', theme.accentColor);
  target.style.setProperty('--ag-bg', theme.backgroundColor);
  target.style.setProperty('--ag-surface', theme.surfaceColor);
  target.style.setProperty('--ag-text', theme.textColor);
  if (theme.buttonColor) {
    target.style.setProperty('--ag-btn-bg', theme.buttonColor);
  } else {
    target.style.removeProperty('--ag-btn-bg');
  }
  if (theme.buttonTextColor) {
    target.style.setProperty('--ag-btn-text', theme.buttonTextColor);
  } else {
    target.style.removeProperty('--ag-btn-text');
  }
  target.style.setProperty('--ag-radius', `${theme.borderRadiusPx}px`);
  target.style.setProperty('--ag-font-heading', theme.fontFamilyHeading);
  target.style.setProperty('--ag-font-body', theme.fontFamilyBody);

  if (theme.fontStylesheetUrl && typeof document !== 'undefined') {
    const id = 'ag-custom-font-link';
    let link = document.getElementById(id) as HTMLLinkElement | null;
    if (!link) {
      link = document.createElement('link');
      link.id = id;
      link.rel = 'stylesheet';
      document.head.appendChild(link);
    }
    link.href = theme.fontStylesheetUrl;
  }
}

export function formatPrice(
  priceCents: number | null,
  currency: string,
  showPrice: boolean,
  locale: SupportedLocale,
  t: Translator,
): string {
  if (!showPrice || priceCents === null) return t('viewer.priceOnRequest');
  const intlLocale = locale === 'de' ? 'de-DE' : 'en-US';
  return new Intl.NumberFormat(intlLocale, { style: 'currency', currency }).format(priceCents / 100);
}
