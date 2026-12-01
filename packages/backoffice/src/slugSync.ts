import { toArtworkSlug } from './filenameUtils.js';

export function toSlug(input: string): string {
  return toArtworkSlug(input);
}

/**
 * Automatically derives a URL slug from a name/title input while respecting manual edits.
 * - While the slug matches the previously generated slug (or is empty), updates stay in sync.
 * - Once the user edits the slug to a custom value, automatic syncing pauses until cleared.
 */
export function bindAutoSlug(
  form: HTMLFormElement,
  sourceFieldName: string,
  slugFieldName = 'slug',
): void {
  const sourceInput = form.querySelector<HTMLInputElement>(`input[name="${sourceFieldName}"]`);
  const slugInput = form.querySelector<HTMLInputElement>(`input[name="${slugFieldName}"]`);
  if (!sourceInput || !slugInput) return;

  const initialSource = sourceInput.value.trim();
  const initialSlug = slugInput.value.trim();
  let isAutoManaged = initialSlug === '' || initialSlug === toSlug(initialSource);

  slugInput.addEventListener('input', () => {
    const currentSlug = slugInput.value.trim();
    isAutoManaged = currentSlug === '' || currentSlug === toSlug(sourceInput.value);
  });

  sourceInput.addEventListener('input', () => {
    if (!isAutoManaged) return;
    slugInput.value = toSlug(sourceInput.value);
  });
}
