import { describe, expect, it } from 'vitest';
import {
  afterMasterFormSaved,
  canCreateInSection,
  closeMasterFormState,
  isMasterFormVisible,
  selectMasterRowState,
  toggleCreateMasterForm,
} from './masterFormState.js';

describe('masterFormState', () => {
  it('identifies creatable master-detail sections', () => {
    expect(canCreateInSection('exhibitions')).toBe(true);
    expect(canCreateInSection('galleries')).toBe(true);
    expect(canCreateInSection('artists')).toBe(true);
    expect(canCreateInSection('artworks')).toBe(true);
    expect(canCreateInSection('frames')).toBe(true);
    expect(canCreateInSection('pedestals')).toBe(true);
    expect(canCreateInSection('decorations')).toBe(true);
    expect(canCreateInSection('textures')).toBe(true);

    expect(canCreateInSection('inquiries')).toBe(false);
    expect(canCreateInSection('subscribers')).toBe(false);
    expect(canCreateInSection('gallerists')).toBe(false);
  });

  it('hides master-detail forms by default when no row is selected and create is closed', () => {
    const initial = { isCreateOpen: false, selectedId: null };
    expect(isMasterFormVisible('artworks', initial)).toBe(false);
    expect(isMasterFormVisible('exhibitions', initial)).toBe(false);
    expect(isMasterFormVisible('textures', initial)).toBe(false);
    expect(isMasterFormVisible('inquiries', initial)).toBe(false);
    expect(isMasterFormVisible('subscribers', initial)).toBe(false);
  });

  it('shows the master form when create mode is opened for a creatable section', () => {
    const opened = toggleCreateMasterForm('artworks', { isCreateOpen: false, selectedId: null });
    expect(opened).toEqual({ isCreateOpen: true, selectedId: null });
    expect(isMasterFormVisible('artworks', opened)).toBe(true);
  });

  it('toggles the create form closed when Create is clicked again in create mode', () => {
    const closed = toggleCreateMasterForm('artworks', { isCreateOpen: true, selectedId: null });
    expect(closed).toEqual({ isCreateOpen: false, selectedId: null });
    expect(isMasterFormVisible('artworks', closed)).toBe(false);
  });

  it('switches from edit mode to create mode when Create is clicked while editing a row', () => {
    const switched = toggleCreateMasterForm('galleries', { isCreateOpen: false, selectedId: 'gal-1' });
    expect(switched).toEqual({ isCreateOpen: true, selectedId: null });
    expect(isMasterFormVisible('galleries', switched)).toBe(true);
  });

  it('ignores Create toggle on non-creatable sections', () => {
    const state = { isCreateOpen: false, selectedId: null };
    expect(toggleCreateMasterForm('inquiries', state)).toEqual(state);
    expect(toggleCreateMasterForm('subscribers', state)).toEqual(state);
    expect(isMasterFormVisible('inquiries', { isCreateOpen: true, selectedId: null })).toBe(false);
  });

  it('shows the master form when a list row is selected', () => {
    const selected = selectMasterRowState('art-42');
    expect(selected).toEqual({ isCreateOpen: false, selectedId: 'art-42' });
    expect(isMasterFormVisible('artworks', selected)).toBe(true);
    expect(isMasterFormVisible('inquiries', selected)).toBe(true);
    expect(isMasterFormVisible('subscribers', selected)).toBe(false);
  });

  it('hides the master form when cancelled or closed', () => {
    const closed = closeMasterFormState();
    expect(closed).toEqual({ isCreateOpen: false, selectedId: null });
    expect(isMasterFormVisible('artworks', closed)).toBe(false);
  });

  it('closes the form after creating a new entry and keeps it open after updating an existing entry', () => {
    const afterCreate = afterMasterFormSaved(null);
    expect(isMasterFormVisible('artworks', afterCreate)).toBe(false);

    const afterUpdate = afterMasterFormSaved('art-42');
    expect(isMasterFormVisible('artworks', afterUpdate)).toBe(true);
    expect(afterUpdate.selectedId).toBe('art-42');
  });
});
