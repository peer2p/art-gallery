import type { SectionId } from './router.js';

const CREATABLE_MASTER_SECTIONS: ReadonlySet<SectionId> = new Set<SectionId>([
  'exhibitions',
  'galleries',
  'artists',
  'artworks',
  'frames',
  'pedestals',
  'decorations',
  'textures',
]);

export interface MasterFormViewState {
  isCreateOpen: boolean;
  selectedId: string | null;
}

/**
 * Returns whether the given master-detail section supports creating new records via the master form.
 */
export function canCreateInSection(section: SectionId): boolean {
  return CREATABLE_MASTER_SECTIONS.has(section);
}

/**
 * Determines whether the master form should be rendered for the current section and view state.
 * Master-detail forms stay hidden by default until the user clicks Create or selects a list row.
 */
export function isMasterFormVisible(section: SectionId, state: MasterFormViewState): boolean {
  if (section === 'subscribers') return false;
  if (state.selectedId !== null) return true;
  return state.isCreateOpen && canCreateInSection(section);
}

/**
 * Computes the next state when the user clicks the Create button in the list header.
 * - If already in Create mode, toggles the form closed.
 * - Otherwise (closed or editing an existing item), switches to Create mode.
 */
export function toggleCreateMasterForm(section: SectionId, state: MasterFormViewState): MasterFormViewState {
  if (!canCreateInSection(section)) {
    return state;
  }
  if (state.isCreateOpen && state.selectedId === null) {
    return { isCreateOpen: false, selectedId: null };
  }
  return { isCreateOpen: true, selectedId: null };
}

/**
 * Computes the next state when the user selects a row from the list.
 */
export function selectMasterRowState(rowId: string | null): MasterFormViewState {
  return { isCreateOpen: false, selectedId: rowId };
}

/**
 * Computes the next state when the user cancels or closes the master form.
 */
export function closeMasterFormState(): MasterFormViewState {
  return { isCreateOpen: false, selectedId: null };
}

/**
 * Computes the next state after a successful form submission.
 * Creating a new entry closes the create form; updating keeps the edited entry selected.
 */
export function afterMasterFormSaved(updatedId: string | null): MasterFormViewState {
  return { isCreateOpen: false, selectedId: updatedId };
}
