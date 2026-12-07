import { delegate, hideAll, type Instance as TippyInstance, type Props as TippyProps } from 'tippy.js';

export const DEFAULT_TOOLTIP_TOUCH_MODE: ['hold', number] = ['hold', 450];

/**
 * Immediately hides all currently visible Tippy.js tooltips (e.g. when hiding the viewer HUD).
 */
export function hideAllTooltips(): void {
  hideAll({ duration: 0 });
}

interface TippyElement extends HTMLElement {
  _tippy?: TippyInstance;
}

/**
 * Upgrades a native `title` attribute on an element to `data-tippy-content` so Tippy.js
 * displays the tooltip instead of the browser's native delayed tooltip.
 */
export function upgradeTitleToTippy(el: HTMLElement): boolean {
  const rawTitle = el.getAttribute('title');
  if (!rawTitle || !rawTitle.trim()) return false;

  const text = rawTitle.trim();
  el.dataset.tippyContent = text;
  el.removeAttribute('title');

  // Preserve accessible name for icon-only buttons/links
  if (!el.getAttribute('aria-label') && !(el.textContent ?? '').trim()) {
    el.setAttribute('aria-label', text);
  }

  const tippyEl = el as TippyElement;
  if (tippyEl._tippy) {
    tippyEl._tippy.setContent(text);
  }
  return true;
}

/**
 * Updates the Tippy.js tooltip text on an element (and its `aria-label` when icon-only).
 */
export function setTooltip(el: HTMLElement, text: string): void {
  const trimmed = text.trim();
  if (!trimmed) {
    delete el.dataset.tippyContent;
    el.removeAttribute('title');
    return;
  }
  el.removeAttribute('title');
  el.dataset.tippyContent = trimmed;
  const tippyEl = el as TippyElement;
  if (tippyEl._tippy) {
    tippyEl._tippy.setContent(trimmed);
  }
}

/**
 * Initializes global Tippy.js delegation on `root` (defaults to `document.body`).
 * Automatically converts any `[title]` attribute encountered on hover/focus (or already
 * present in the DOM) into a Tippy.js tooltip.
 * Returns a cleanup callback.
 */
export function initGlobalTooltips(
  root?: HTMLElement,
  options: Partial<TippyProps> = {},
): () => void {
  if (typeof document === 'undefined') {
    return () => undefined;
  }
  const container = root ?? document.body;
  if (!container) {
    return () => undefined;
  }

  // Upgrade any existing static [title] elements immediately
  container.querySelectorAll<HTMLElement>('[title]').forEach((el) => {
    upgradeTitleToTippy(el);
  });

  // Upgrade dynamically inserted [title] elements right before Tippy handles hover/focus
  const handleBeforeInteract = (event: Event) => {
    const target = event.target as HTMLElement | null;
    if (!target || typeof target.closest !== 'function') return;
    const titled = target.closest<HTMLElement>('[title]');
    if (titled && container.contains(titled)) {
      upgradeTitleToTippy(titled);
    }
  };

  container.addEventListener('mouseover', handleBeforeInteract, true);
  container.addEventListener('focusin', handleBeforeInteract, true);
  container.addEventListener('touchstart', handleBeforeInteract, { capture: true, passive: true });

  const instance = delegate(container, {
    target: '[data-tippy-content]',
    placement: 'top',
    delay: [120, 40],
    duration: [140, 100],
    arrow: true,
    touch: DEFAULT_TOOLTIP_TOUCH_MODE,
    hideOnClick: true,
    appendTo: (reference) => reference.closest('dialog[open]') ?? document.body,
    ...options,
  });

  return () => {
    container.removeEventListener('mouseover', handleBeforeInteract, true);
    container.removeEventListener('focusin', handleBeforeInteract, true);
    container.removeEventListener('touchstart', handleBeforeInteract, true);
    instance.destroy();
  };
}
