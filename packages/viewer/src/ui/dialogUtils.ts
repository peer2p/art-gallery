import type { ExhibitionThemeConfig, SupportedLocale, Translator } from '@art-gallery/shared';

let cachedSupportsDisplayTransition: boolean | undefined;

function canTransitionDisplay(): boolean {
  if (cachedSupportsDisplayTransition !== undefined) return cachedSupportsDisplayTransition;
  if (
    typeof window === 'undefined' ||
    typeof document === 'undefined' ||
    !window.CSS?.supports?.('transition-behavior', 'allow-discrete') ||
    !document.body
  ) {
    return false;
  }
  const probe = document.createElement('div');
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  document.body.appendChild(probe);
  void getComputedStyle(probe).display;
  probe.style.display = 'none';
  cachedSupportsDisplayTransition = getComputedStyle(probe).display === 'block';
  probe.remove();
  return cachedSupportsDisplayTransition;
}

function supportsTopLayerExit(): boolean {
  return typeof window !== 'undefined' && Boolean(window.CSS?.supports?.('overlay', 'auto')) && canTransitionDisplay();
}

/**
 * Closes a modal <dialog> cleanly, running a data-closing fallback animation
 * on browsers that do not yet support top-layer `overlay` + discrete `display` exit transitions.
 */
export async function closeDialogWithAnimation(dialog: HTMLDialogElement): Promise<void> {
  if (!dialog.open) return;
  if (!supportsTopLayerExit() && typeof dialog.getAnimations === 'function') {
    dialog.setAttribute('data-closing', '');
    const animations = dialog.getAnimations({ subtree: true });
    if (animations.length > 0) {
      await Promise.race([
        Promise.allSettled(animations.map((a) => a.finished)),
        new Promise((resolve) => setTimeout(resolve, 400)),
      ]);
    }
    if (!dialog.hasAttribute('data-closing')) return;
    dialog.removeAttribute('data-closing');
  }

  if (typeof dialog.close === 'function') {
    dialog.close();
  } else {
    dialog.removeAttribute('open');
  }
}

/**
 * Safari fallback for <dialog closedby="any"> light-dismiss behavior, plus
 * routing native cancel events through animated exit on browsers without `overlay` transitions.
 */
export function enableDialogLightDismissFallback(dialog: HTMLDialogElement): void {
  dialog.addEventListener('cancel', (event) => {
    if (!supportsTopLayerExit() && typeof dialog.getAnimations === 'function') {
      event.preventDefault();
      void closeDialogWithAnimation(dialog);
    }
  });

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
      void closeDialogWithAnimation(dialog);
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
