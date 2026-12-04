let fieldIdCounter = 0;

/**
 * Enhances form accessibility across all `.bo-field` containers inside `root`:
 * - Links `<label>` elements to their primary control via `for` / `id` if missing.
 * - Appends a visual `*` indicator (`aria-hidden="true"`) to labels of `required` controls.
 */
export function enhanceFormAccessibility(root: ParentNode): void {
  root.querySelectorAll<HTMLElement>('.bo-field').forEach((field) => {
    const label = field.querySelector<HTMLLabelElement>(':scope > label');
    if (!label) return;
    if (label.querySelector('input[type="checkbox"], input[type="radio"]')) return;

    const control = field.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
      'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), select, textarea',
    );
    if (!control) return;

    if (!label.htmlFor) {
      if (!control.id) {
        fieldIdCounter += 1;
        control.id = `bo-fld-${fieldIdCounter}`;
      }
      label.htmlFor = control.id;
    }

    if (control.required && !label.querySelector('.bo-required-mark')) {
      const mark = document.createElement('span');
      mark.className = 'bo-required-mark';
      mark.setAttribute('aria-hidden', 'true');
      mark.textContent = '*';
      label.append(' ', mark);
    }
  });
}

/**
 * Synchronizes visual active/inactive state of `[data-depends-on="<checkboxName>"]`
 * containers inside `root` without disabling inputs (so FormData values stay intact).
 */
export function syncConditionalFieldGroups(root: ParentNode): void {
  root.querySelectorAll<HTMLElement>('[data-depends-on]').forEach((group) => {
    const depName = group.dataset.dependsOn?.trim();
    if (!depName) return;
    const form = group.closest('form') ?? root;
    const checkbox = form.querySelector<HTMLInputElement>(`input[type="checkbox"][name="${depName}"]`);
    if (!checkbox) return;
    const active = checkbox.checked;
    group.classList.toggle('bo-dependent--inactive', !active);
    group.setAttribute('aria-disabled', String(!active));
  });
}

/**
 * Binds change listeners for `[data-depends-on]` conditional field groups inside `root`
 * and runs an initial sync.
 */
export function bindConditionalFieldGroups(root: ParentNode): void {
  const seen = new Set<HTMLInputElement>();
  root.querySelectorAll<HTMLElement>('[data-depends-on]').forEach((group) => {
    const depName = group.dataset.dependsOn?.trim();
    if (!depName) return;
    const form = group.closest('form') ?? root;
    const checkbox = form.querySelector<HTMLInputElement>(`input[type="checkbox"][name="${depName}"]`);
    if (!checkbox || seen.has(checkbox)) return;
    seen.add(checkbox);
    checkbox.addEventListener('change', () => {
      syncConditionalFieldGroups(form);
    });
  });
  syncConditionalFieldGroups(root);
}
