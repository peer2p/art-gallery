export type DecorationSourceSelection = '' | 'gltf' | 'procedural' | 'decal' | 'video' | 'text_mesh';

const VALID_SOURCES = new Set<string>(['gltf', 'procedural', 'decal', 'video', 'text_mesh']);

/**
 * Resolves whether a section/field tagged with `data-dec-for` should be visible
 * for the currently selected decoration source type.
 */
export function isDecorationSectionVisible(
  rule: string,
  selectedType: DecorationSourceSelection,
): boolean {
  if (!VALID_SOURCES.has(selectedType)) return false;
  const tokens = rule
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);
  if (tokens.includes('any')) return true;
  return tokens.includes(selectedType);
}

/**
 * Applies visibility and disabled state to all `[data-dec-for]` blocks inside a
 * decoration form according to the currently selected source type.
 */
export function syncDecorationFormVisibility(form: HTMLFormElement): DecorationSourceSelection {
  const typeSelect = form.querySelector<HTMLSelectElement>('select[name="type"]');
  const raw = typeSelect?.value ?? '';
  const selectedType: DecorationSourceSelection = VALID_SOURCES.has(raw)
    ? (raw as DecorationSourceSelection)
    : '';

  const conditionalEls = Array.from(form.querySelectorAll<HTMLElement>('[data-dec-for]'));
  for (const el of conditionalEls) {
    const rule = el.dataset.decFor ?? '';
    const visible = isDecorationSectionVisible(rule, selectedType);
    el.hidden = !visible;
    el.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | HTMLButtonElement>(
      'input, select, textarea, button',
    ).forEach((ctrl) => {
      ctrl.disabled = !visible;
    });
  }

  return selectedType;
}

/**
 * Binds dynamic source-type switching for the decoration create/edit form.
 * In create mode, no fields (other than source type) are shown until a source is chosen,
 * and switching source type updates the default `collidable` checkbox unless the user
 * has explicitly toggled it.
 */
export function bindDecorationFormControls(form: HTMLFormElement): void {
  const typeSelect = form.querySelector<HTMLSelectElement>('select[name="type"]');
  if (!typeSelect) return;

  const isCreateMode = form.dataset.decMode === 'create';
  const collidableInput = form.querySelector<HTMLInputElement>('input[name="collidable"]');
  let collidableUserTouched = false;

  collidableInput?.addEventListener('change', () => {
    collidableUserTouched = true;
  });

  const handleTypeChange = () => {
    const selectedType = syncDecorationFormVisibility(form);
    if (isCreateMode && collidableInput && !collidableUserTouched && selectedType !== '') {
      collidableInput.checked = selectedType !== 'decal' && selectedType !== 'video' && selectedType !== 'text_mesh';
    }
  };

  typeSelect.addEventListener('change', handleTypeChange);
  syncDecorationFormVisibility(form);
}
