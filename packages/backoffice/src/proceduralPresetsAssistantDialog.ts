import {
  proceduralDecorationKindSchema,
  renderIcon,
  type ProceduralDecorationKind,
  type TranslationKey,
  type Translator,
} from '@art-gallery/shared';
import { attachLightDismissFallback } from './helpDialog.js';

export const PROCEDURAL_DECORATION_LABEL_KEYS: Record<ProceduralDecorationKind, TranslationKey> = {
  museum_bench: 'backoffice.decorations.kindBench',
  round_bench: 'backoffice.decorations.kindRoundBench',
  wooden_bench: 'backoffice.decorations.kindWoodenBench',
  l_bench: 'backoffice.decorations.kindLBench',
  lounge_chair: 'backoffice.decorations.kindLoungeChair',
  plant_pot: 'backoffice.decorations.kindPlantPot',
  planter_box: 'backoffice.decorations.kindPlanterBox',
  olive_tree: 'backoffice.decorations.kindOliveTree',
  fiddle_leaf_fig: 'backoffice.decorations.kindFiddleLeafFig',
  monstera_plant: 'backoffice.decorations.kindMonsteraPlant',
  snake_plant: 'backoffice.decorations.kindSnakePlant',
  bamboo_planter: 'backoffice.decorations.kindBambooPlanter',
  dried_branch_vase: 'backoffice.decorations.kindDriedBranchVase',
  info_kiosk: 'backoffice.decorations.kindInfoKiosk',
  sculpture_platform: 'backoffice.decorations.kindSculpturePlatform',
  sculpture_pedestal: 'backoffice.decorations.kindSculpturePedestal',
  display_vitrine: 'backoffice.decorations.kindDisplayVitrine',
  reception_desk: 'backoffice.decorations.kindReceptionDesk',
  floor_lamp: 'backoffice.decorations.kindFloorLamp',
  stanchion_barrier: 'backoffice.decorations.kindStanchionBarrier',
  catalog_table: 'backoffice.decorations.kindCatalogTable',
  easel_display: 'backoffice.decorations.kindEaselDisplay',
  wall_divider: 'backoffice.decorations.kindWallDivider',
};

export interface ProceduralDecorationCreatePayload {
  name: string;
  type: 'procedural';
  proceduralKind: ProceduralDecorationKind;
  collidable: boolean;
}

export interface ProceduralPresetsAssistantDialogOptions {
  existingDecorations: Array<Record<string, unknown>>;
  t: Translator;
  createDecoration: (payload: ProceduralDecorationCreatePayload) => Promise<unknown>;
  onCreated: (createdCount: number) => void | Promise<void>;
}

function escapeHtml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Returns all built-in procedural decoration kinds that are not yet present
 * in the user's saved decorations list.
 */
export function getMissingProceduralDecorationKinds(
  existingDecorations: Array<Record<string, unknown>>,
): ProceduralDecorationKind[] {
  const existingKinds = new Set<string>();
  for (const dec of existingDecorations) {
    if (dec.type === 'procedural' && typeof dec.proceduralKind === 'string' && dec.proceduralKind) {
      existingKinds.add(dec.proceduralKind);
    }
  }
  return proceduralDecorationKindSchema.options.filter((kind) => !existingKinds.has(kind));
}

/**
 * Builds creation payloads for the given procedural decoration kinds using their localized preset names.
 */
export function buildMissingProceduralDecorationPayloads(
  missingKinds: ProceduralDecorationKind[],
  collidable: boolean,
  t: Translator,
): ProceduralDecorationCreatePayload[] {
  return missingKinds.map((kind) => ({
    name: t(PROCEDURAL_DECORATION_LABEL_KEYS[kind]),
    type: 'procedural',
    proceduralKind: kind,
    collidable,
  }));
}

export function openProceduralPresetsAssistantDialog(
  opts: ProceduralPresetsAssistantDialogOptions,
): HTMLDialogElement {
  const { existingDecorations, t, createDecoration, onCreated } = opts;
  const missingKinds = getMissingProceduralDecorationKinds(existingDecorations);

  const dialog = document.createElement('dialog');
  dialog.className = 'bo-assistant-dialog';
  dialog.setAttribute('closedby', 'any');
  dialog.setAttribute('aria-labelledby', 'bo-preset-assistant-title');

  const bodyContentHtml =
    missingKinds.length === 0
      ? `<p class="bo-assistant-summary">${escapeHtml(t('backoffice.decorations.presetAssistantAllExist'))}</p>`
      : `
        <p class="bo-assistant-summary">${escapeHtml(
          t('backoffice.decorations.presetAssistantSummary', { count: missingKinds.length }),
        )}</p>
        <ul class="bo-preset-assistant-list" data-preset-assistant-list>
          ${missingKinds
            .map((kind) => `<li>${escapeHtml(t(PROCEDURAL_DECORATION_LABEL_KEYS[kind]))}</li>`)
            .join('')}
        </ul>
        <div class="bo-assistant-checks">
          <label class="bo-assistant-check">
            <input type="checkbox" name="collidable" checked />
            <span>${escapeHtml(t('backoffice.decorations.presetAssistantCollidable'))}</span>
          </label>
        </div>
      `;

  dialog.innerHTML = `
    <form class="bo-assistant-form" method="dialog">
      <header class="bo-assistant-header">
        <h1 id="bo-preset-assistant-title" class="bo-heading-icon">
          ${renderIcon('sparkles', { size: 17 })}
          <span>${escapeHtml(t('backoffice.decorations.presetAssistantTitle'))}</span>
        </h1>
        <button
          type="submit"
          value="cancel"
          formnovalidate
          class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon"
          aria-label="${escapeHtml(t('common.close'))}"
          title="${escapeHtml(t('common.close'))}"
        >${renderIcon('x', { size: 15 })}</button>
      </header>

      <div class="bo-assistant-body">
        ${bodyContentHtml}
        <p class="bo-status-inline bo-status-inline--error" data-preset-assistant-error hidden></p>
      </div>

      <footer class="bo-assistant-footer">
        <button type="submit" value="cancel" formnovalidate class="bo-btn bo-btn--secondary" data-preset-assistant-cancel>
          ${escapeHtml(t('common.cancel'))}
        </button>
        <button
          type="submit"
          value="confirm"
          class="bo-btn bo-btn--primary"
          data-preset-assistant-confirm
          ${missingKinds.length === 0 ? 'disabled' : ''}
        >
          ${escapeHtml(t('backoffice.decorations.presetAssistantConfirm', { count: missingKinds.length }))}
        </button>
      </footer>
    </form>
  `;

  document.body.appendChild(dialog);
  attachLightDismissFallback(dialog);

  const form = dialog.querySelector<HTMLFormElement>('.bo-assistant-form')!;
  const confirmBtn = dialog.querySelector<HTMLButtonElement>('[data-preset-assistant-confirm]')!;
  const cancelBtn = dialog.querySelector<HTMLButtonElement>('[data-preset-assistant-cancel]')!;
  const errorEl = dialog.querySelector<HTMLElement>('[data-preset-assistant-error]')!;

  let isSubmitting = false;

  form.addEventListener('submit', (ev) => {
    const submitter = (ev as SubmitEvent).submitter as HTMLButtonElement | null;
    if (submitter && submitter.value === 'cancel') {
      return;
    }
    ev.preventDefault();
    if (isSubmitting || missingKinds.length === 0) return;

    isSubmitting = true;
    errorEl.hidden = true;
    errorEl.textContent = '';

    const collidableInput = form.querySelector<HTMLInputElement>('input[name="collidable"]');
    const collidable = collidableInput ? collidableInput.checked : true;
    const payloads = buildMissingProceduralDecorationPayloads(missingKinds, collidable, t);

    confirmBtn.disabled = true;
    cancelBtn.disabled = true;
    confirmBtn.textContent = t('backoffice.decorations.presetAssistantCreating');

    void (async () => {
      let createdCount = 0;
      try {
        for (const payload of payloads) {
          await createDecoration(payload);
          createdCount += 1;
        }
        if (typeof dialog.close === 'function') {
          dialog.close('confirm');
        } else {
          dialog.remove();
        }
        await onCreated(createdCount);
      } catch (err) {
        isSubmitting = false;
        confirmBtn.disabled = false;
        cancelBtn.disabled = false;
        confirmBtn.textContent = t('backoffice.decorations.presetAssistantConfirm', {
          count: missingKinds.length,
        });
        errorEl.textContent = t('backoffice.status.actionError', { details: String(err) });
        errorEl.hidden = false;
        if (createdCount > 0) {
          await onCreated(createdCount);
        }
      }
    })();
  });

  dialog.addEventListener('close', () => {
    dialog.remove();
  });

  if (typeof dialog.showModal === 'function') {
    dialog.showModal();
  } else {
    dialog.setAttribute('open', '');
  }

  return dialog;
}
