import { renderIcon, type TranslationKey, type Translator } from '@art-gallery/shared';
import type { SectionId } from './router.js';

export type HelpTopic = SectionId | 'editor3d' | 'ai' | 'imageEditor';

function escapeHtml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Enables click-outside light-dismiss on `<dialog closedby="any">` in browsers
 * that do not yet support the native `closedby` attribute (e.g. Safari).
 */
export function attachLightDismissFallback(dialog: HTMLDialogElement): void {
  if ('closedBy' in HTMLDialogElement.prototype) return;

  const isOutside = (event: PointerEvent): boolean => {
    const rect = dialog.getBoundingClientRect();
    return (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    );
  };

  let pressedOutside = false;
  dialog.addEventListener('pointerdown', (event) => {
    pressedOutside = isOutside(event);
  });
  dialog.addEventListener('pointerup', (event) => {
    if (pressedOutside && isOutside(event)) {
      dialog.close();
    }
    pressedOutside = false;
  });
}

export function renderHelpButton(topic: HelpTopic, t: Translator): string {
  const label = t('backoffice.help.button');
  return `<button type="button" class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon bo-help-trigger" data-open-help="${escapeHtml(topic)}" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}">
    ${renderIcon('help-circle', { size: 16 })}
  </button>`;
}

export function openHelpDialog(topic: HelpTopic, t: Translator): HTMLDialogElement {
  const titleKey = `backoffice.help.${topic}.title` as TranslationKey;
  const introKey = `backoffice.help.${topic}.intro` as TranslationKey;
  const tipsKey = `backoffice.help.${topic}.tips` as TranslationKey;

  const title = t(titleKey);
  const intro = t(introKey);
  const tips = t(tipsKey)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  const headingId = `bo-help-title-${topic}`;
  const dialog = document.createElement('dialog');
  dialog.className = 'bo-help-dialog';
  dialog.setAttribute('closedby', 'any');
  dialog.setAttribute('aria-labelledby', headingId);

  dialog.innerHTML = `
    <div class="bo-help-shell">
      <header class="bo-help-header">
        <h1 id="${escapeHtml(headingId)}">${escapeHtml(title)}</h1>
        <form method="dialog">
          <button type="submit" class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon" autofocus aria-label="${escapeHtml(t('common.close'))}" title="${escapeHtml(t('common.close'))}">${renderIcon('x', { size: 15 })}</button>
        </form>
      </header>
      <div class="bo-help-body">
        <p class="bo-help-intro">${escapeHtml(intro)}</p>
        ${
          tips.length > 0
            ? `<ul class="bo-help-list">${tips.map((tip) => `<li>${escapeHtml(tip)}</li>`).join('')}</ul>`
            : ''
        }
      </div>
      <footer class="bo-help-footer">
        <form method="dialog">
          <button type="submit" class="bo-btn bo-btn--primary">${escapeHtml(t('common.close'))}</button>
        </form>
      </footer>
    </div>
  `;

  attachLightDismissFallback(dialog);
  dialog.addEventListener('close', () => {
    dialog.returnValue = '';
    dialog.remove();
  });

  document.body.appendChild(dialog);
  if (typeof dialog.showModal === 'function') {
    dialog.showModal();
  } else {
    dialog.setAttribute('open', '');
  }
  return dialog;
}

export function bindHelpTriggers(container: ParentNode, t: Translator): void {
  container.querySelectorAll<HTMLButtonElement>('[data-open-help]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const topic = btn.dataset.openHelp as HelpTopic | undefined;
      if (!topic) return;
      openHelpDialog(topic, t);
    });
  });
}
