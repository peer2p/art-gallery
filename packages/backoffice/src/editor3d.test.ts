// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { createTranslator } from '@art-gallery/shared';
import {
  buildArtworkPreviewSpec,
  buildAutoHangCandidates,
  clampPlacementScale,
  collectAllPlacementIds,
  computeOtherExhibitionPlacedCounts,
  filterArtworksByArtist,
  filterEditorArtworks,
  formatAngleDeg,
  getArtworkThumbnailUrl,
  isInheritedDecorationPlacement,
  openClearAllConfirmDialog,
  partitionArtworksByPlacement,
  pickInitialArtistId,
  resolveEditorBackLabelKey,
  resolveNextArtworkSelection,
  sortArtistsByName,
} from './editor3d.js';

describe('@art-gallery/backoffice PlacementEditor3D helpers', () => {
  const artists = [
    { id: 'a-2', name: 'Zora Kunst' },
    { id: 'a-1', name: 'Anna Weber' },
    { id: 'a-3', name: 'Max Bauer' },
  ];

  const artworks = [
    { id: 'w-1', artistId: 'a-3', title: 'Lichtstudie' },
    { id: 'w-2', artistId: 'a-2', title: 'Form I' },
    { id: 'w-3', artistId: 'a-3', title: 'Lichtstudie II' },
  ];

  it('sorts artists alphabetically by name without mutating input', () => {
    const sorted = sortArtistsByName(artists);
    expect(sorted.map((a) => a.id)).toEqual(['a-1', 'a-3', 'a-2']);
    expect(artists[0].id).toBe('a-2');
  });

  it('filters artworks strictly by selected artist', () => {
    expect(filterArtworksByArtist(artworks, 'a-3').map((w) => w.id)).toEqual(['w-1', 'w-3']);
    expect(filterArtworksByArtist(artworks, 'a-1')).toEqual([]);
  });

  it('picks the first alphabetically sorted artist that has artworks', () => {
    // Anna Weber (a-1) has 0 artworks, so Max Bauer (a-3) is selected first
    expect(pickInitialArtistId(artists, artworks)).toBe('a-3');
    // Falls back to first sorted artist when no artworks exist
    expect(pickInitialArtistId(artists, [])).toBe('a-1');
  });

  it('formats normalized rotation angles cleanly', () => {
    expect(formatAngleDeg(0)).toBe('0°');
    expect(formatAngleDeg(45)).toBe('45°');
    expect(formatAngleDeg(360)).toBe('0°');
    expect(formatAngleDeg(-45)).toBe('315°');
  });

  it('builds artwork preview specs resolving default frame and pedestal dimensions', () => {
    const frames = [
      {
        id: 'f-1',
        type: 'procedural',
        profileWidthCm: 3,
        profileDepthCm: 4,
        matboardWidthCm: 5,
        paddingCm: 0.5,
      },
    ];
    const pedestals = [
      {
        id: 'p-1',
        widthCm: 45,
        depthCm: 45,
        heightCm: 110,
      },
    ];

    const paintingSpec = buildArtworkPreviewSpec(
      { id: 'w-1', kind: 'painting', widthCm: 80, heightCm: 60, depthCm: 2, defaultFrameId: 'f-1' },
      frames,
      pedestals,
    );
    expect(paintingSpec.kind).toBe('painting');
    expect(paintingSpec.widthCm).toBe(80);
    expect(paintingSpec.heightCm).toBe(60);
    expect(paintingSpec.frame).toEqual({
      type: 'procedural',
      profileWidthCm: 3,
      profileDepthCm: 4,
      matboardWidthCm: 5,
      paddingCm: 0.5,
    });
    expect(paintingSpec.pedestal).toBeNull();

    const sculptureSpec = buildArtworkPreviewSpec(
      { id: 'w-2', kind: 'sculpture', widthCm: 30, heightCm: 55, depthCm: 25, defaultPedestalId: 'p-1' },
      frames,
      pedestals,
    );
    expect(sculptureSpec.kind).toBe('sculpture');
    expect(sculptureSpec.frame).toBeNull();
    expect(sculptureSpec.pedestal).toEqual({ widthCm: 45, depthCm: 45, heightCm: 110 });
  });

  it('identifies gallery-inherited decorations only when editing an exhibition', () => {
    expect(isInheritedDecorationPlacement(false, { source: 'gallery' })).toBe(true);
    expect(isInheritedDecorationPlacement(false, { source: 'exhibition' })).toBe(false);
    expect(isInheritedDecorationPlacement(false, {})).toBe(false);
    expect(isInheritedDecorationPlacement(true, { source: 'gallery' })).toBe(false);
    expect(isInheritedDecorationPlacement(false, null)).toBe(false);
  });

  it('resolves artwork thumbnail URLs and excludes sculptures', () => {
    expect(
      getArtworkThumbnailUrl({
        id: 'w-1',
        kind: 'painting',
        thumbnailUrl: '/api/assets/a1/thumbnail',
        primaryAssetId: 'a1',
      }),
    ).toBe('/api/assets/a1/thumbnail');

    expect(
      getArtworkThumbnailUrl({
        id: 'w-2',
        kind: 'painting',
        primaryAssetId: 'a2',
      }),
    ).toBe('/api/assets/a2/thumbnail');

    expect(
      getArtworkThumbnailUrl({
        id: 'w-3',
        kind: 'painting',
        primaryAssetUrl: '/api/assets/a3/file',
      }),
    ).toBe('/api/assets/a3/file');

    expect(
      getArtworkThumbnailUrl({
        id: 'w-4',
        kind: 'sculpture',
        primaryAssetId: 'a4',
      }),
    ).toBeNull();

    expect(
      getArtworkThumbnailUrl({
        id: 'w-6',
        kind: 'video',
        primaryAssetId: 'a6',
        primaryAssetUrl: '/api/assets/a6/file',
      }),
    ).toBeNull();

    expect(getArtworkThumbnailUrl({ id: 'w-5', kind: 'painting' })).toBeNull();
  });

  it('partitions artworks into unhung and hung lists preserving order', () => {
    const counts = new Map<string, number>([
      ['w-2', 1],
      ['w-3', 2],
    ]);
    const list = [
      { id: 'w-1', title: 'First' },
      { id: 'w-2', title: 'Second' },
      { id: 'w-3', title: 'Third' },
      { id: 'w-4', title: 'Fourth' },
    ];

    const partitioned = partitionArtworksByPlacement(list, (id) => counts.get(id) ?? 0);
    expect(partitioned.unhung.map((a) => a.id)).toEqual(['w-1', 'w-4']);
    expect(partitioned.hung.map((a) => a.id)).toEqual(['w-2', 'w-3']);
  });

  it('resolves next artwork selection and auto-advances to unhung after placing full edition', () => {
    const unhung = [{ id: 'w-2', editionSize: 1 }];
    const hung = [
      { id: 'w-1', editionSize: 1 },
      { id: 'w-3', editionSize: 3 },
    ];
    const counts = new Map<string, number>([
      ['w-1', 1],
      ['w-3', 1],
    ]);
    const getCount = (id: string) => counts.get(id) ?? 0;

    // Auto-advances when just-placed single-edition artwork is now full
    expect(resolveNextArtworkSelection({ unhung, hung }, 'w-1', true, getCount)).toBe('w-2');

    // Keeps selection when multi-edition artwork still has remaining capacity
    expect(resolveNextArtworkSelection({ unhung, hung }, 'w-3', true, getCount)).toBe('w-3');

    // Keeps explicitly selected hung artwork when not advancing after place
    expect(resolveNextArtworkSelection({ unhung, hung }, 'w-1', false, getCount)).toBe('w-1');

    // Falls back to first unhung artwork when current selection is missing
    expect(resolveNextArtworkSelection({ unhung, hung }, 'missing', false, getCount)).toBe('w-2');

    // Falls back to first hung artwork when all artworks are hung
    expect(resolveNextArtworkSelection({ unhung: [], hung }, 'missing', false, getCount)).toBe('w-1');

    // Returns empty string when artist has no artworks
    expect(resolveNextArtworkSelection({ unhung: [], hung: [] }, 'w-1', false, getCount)).toBe('');
  });

  it('builds auto-hang candidates only from unhung paintings of the active artist with outer frame bounds', () => {
    const frames = [
      {
        id: 'f-1',
        type: 'procedural',
        profileWidthCm: 5,
        profileDepthCm: 4,
        matboardWidthCm: 5,
        paddingCm: 0,
      },
    ];
    const items = [
      { id: 'p-1', artistId: 'a-1', kind: 'painting', title: 'Oil I', medium: 'Oil', widthCm: 80, heightCm: 100, defaultFrameId: 'f-1' },
      { id: 'p-2', artistId: 'a-1', kind: 'painting', title: 'Already Hung', medium: 'Oil', widthCm: 60, heightCm: 80 },
      { id: 's-1', artistId: 'a-1', kind: 'sculpture', title: 'Bronze Bust', widthCm: 40, heightCm: 60 },
      { id: 'p-3', artistId: 'a-2', kind: 'painting', title: 'Other Artist', widthCm: 70, heightCm: 90 },
    ];
    const placedCounts = new Map<string, number>([['p-2', 1]]);

    const candidates = buildAutoHangCandidates(
      items,
      'a-1',
      (id) => placedCounts.get(id) ?? 0,
      frames,
      [],
    );

    expect(candidates).toHaveLength(1);
    expect(candidates[0].id).toBe('p-1');
    expect(candidates[0].medium).toBe('Oil');
    // 80cm + 2*(5+5)cm = 100cm = 1.0m, 100cm + 20cm = 120cm = 1.2m
    expect(candidates[0].outerWidthMeters).toBeCloseTo(1.0, 2);
    expect(candidates[0].outerHeightMeters).toBeCloseTo(1.2, 2);
  });

  it('collects all placement IDs across all artworks in an exhibition', () => {
    const map = new Map<string, string[]>([
      ['w-1', ['p-1', 'p-2']],
      ['w-2', ['p-3']],
      ['w-3', []],
    ]);

    expect(collectAllPlacementIds(map)).toEqual(['p-1', 'p-2', 'p-3']);
    expect(collectAllPlacementIds(new Map())).toEqual([]);
  });

  it('opens a confirmation dialog for unhanging all artworks and only confirms on accept', () => {
    const t = createTranslator('en');
    const onConfirm = vi.fn();

    const dialog = openClearAllConfirmDialog({
      placedCount: 7,
      t,
      onConfirm,
    });

    expect(dialog.getAttribute('closedby')).toBe('any');
    expect(dialog.getAttribute('aria-labelledby')).toBe('bo-confirm-clear-all-title');
    expect(dialog.getAttribute('aria-describedby')).toBe('bo-confirm-clear-all-body');
    expect(dialog.getAttribute('role')).toBeNull();
    expect(dialog.textContent).toContain('7');

    // Safe action (Cancel) has autofocus for destructive confirmation
    const cancelBtn = dialog.querySelector<HTMLButtonElement>('[data-confirm-cancel]');
    expect(cancelBtn?.hasAttribute('autofocus')).toBe(true);

    // Dismissing with cancel does not invoke onConfirm
    dialog.returnValue = 'cancel';
    dialog.dispatchEvent(new Event('close'));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(dialog.isConnected).toBe(false);
    expect(dialog.returnValue).toBe('');

    // Confirming invokes onConfirm and cleans up dialog
    const confirmDialog = openClearAllConfirmDialog({
      placedCount: 4,
      t,
      onConfirm,
    });
    confirmDialog.returnValue = 'confirm';
    confirmDialog.dispatchEvent(new Event('close'));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(confirmDialog.isConnected).toBe(false);
    expect(confirmDialog.returnValue).toBe('');
  });

  it('resolves the editor back button label key for exhibition and gallery list/form flows', () => {
    expect(resolveEditorBackLabelKey(false, false)).toBe('backoffice.editor.back');
    expect(resolveEditorBackLabelKey(false, true)).toBe('backoffice.editor.backToExhibitionForm');
    expect(resolveEditorBackLabelKey(true, false)).toBe('backoffice.editor.backToGalleries');
    expect(resolveEditorBackLabelKey(true, true)).toBe('backoffice.editor.backToGalleryForm');

    const tDe = createTranslator('de');
    const tEn = createTranslator('en');
    expect(tDe('backoffice.galleries.saveAndDecorate')).toBe('Speichern & Dekorieren');
    expect(tEn('backoffice.galleries.saveAndDecorate')).toBe('Save & Decorate');
    expect(tDe('backoffice.exhibitions.saveAndHang')).toBe('Speichern & Hängen');
    expect(tEn('backoffice.exhibitions.saveAndHang')).toBe('Save & Hang');
    expect(tDe(resolveEditorBackLabelKey(true, true))).toBe('← Zurück zur Galerie');
    expect(tEn(resolveEditorBackLabelKey(true, true))).toBe('← Back to Gallery');
    expect(tDe(resolveEditorBackLabelKey(false, true))).toBe('← Zurück zur Exhibition');
    expect(tEn(resolveEditorBackLabelKey(false, true))).toBe('← Back to Exhibition');
  });

  it('clamps sculpture placement scale overrides safely to [0.05, 20]', () => {
    expect(clampPlacementScale(1.5)).toBe(1.5);
    expect(clampPlacementScale(0.01)).toBe(0.05);
    expect(clampPlacementScale(42)).toBe(20);
    expect(clampPlacementScale(0)).toBe(1);
    expect(clampPlacementScale(-3)).toBe(1);
    expect(clampPlacementScale(Number.NaN)).toBe(1);
  });

  it('filters editor artworks by optional artist, kind, and global unplaced status across exhibitions', () => {
    const richArtworks = [
      { id: 'w-1', artistId: 'a-1', kind: 'painting', title: 'Canvas A', placementCount: 0 },
      { id: 'w-2', artistId: 'a-1', kind: 'sculpture', title: 'Bronze B', placementCount: 1 }, // placed in another exhibition
      { id: 'w-3', artistId: 'a-2', kind: 'sculpture', title: 'Marble C', placementCount: 0 },
      { id: 'w-4', artistId: 'a-2', kind: 'video', title: 'Loop D', placementCount: 2 }, // 1 here + 1 elsewhere
      { id: 'w-5', artistId: 'a-1', kind: 'painting', title: 'Canvas E', placementCount: 1 }, // 1 in current exhibition only
    ];
    const currentCounts = new Map<string, number>([
      ['w-4', 1],
      ['w-5', 1],
    ]);
    const otherCounts = computeOtherExhibitionPlacedCounts(richArtworks, (id) => currentCounts.get(id) ?? 0);
    expect(otherCounts.get('w-1')).toBe(0);
    expect(otherCounts.get('w-2')).toBe(1);
    expect(otherCounts.get('w-3')).toBe(0);
    expect(otherCounts.get('w-4')).toBe(1);
    expect(otherCounts.get('w-5')).toBe(0);

    const getGlobal = (id: string) => (otherCounts.get(id) ?? 0) + (currentCounts.get(id) ?? 0);

    // No filters -> all artworks
    expect(
      filterEditorArtworks(richArtworks, {
        artistId: '',
        kind: '',
        unplacedOnly: false,
        getGlobalPlacedCount: getGlobal,
      }).map((a) => a.id),
    ).toEqual(['w-1', 'w-2', 'w-3', 'w-4', 'w-5']);

    // Unplaced globally (excludes w-2 in other exhibition, w-4, and w-5 in current exhibition)
    expect(
      filterEditorArtworks(richArtworks, {
        artistId: '',
        kind: '',
        unplacedOnly: true,
        getGlobalPlacedCount: getGlobal,
      }).map((a) => a.id),
    ).toEqual(['w-1', 'w-3']);

    // Unhanging w-5 in current exhibition makes it immediately eligible for unplacedOnly
    currentCounts.delete('w-5');
    expect(
      filterEditorArtworks(richArtworks, {
        artistId: 'a-1',
        kind: 'painting',
        unplacedOnly: true,
        getGlobalPlacedCount: getGlobal,
      }).map((a) => a.id),
    ).toEqual(['w-1', 'w-5']);

    // Type filter only (sculptures across all artists)
    expect(
      filterEditorArtworks(richArtworks, {
        artistId: '',
        kind: 'sculpture',
        unplacedOnly: false,
        getGlobalPlacedCount: getGlobal,
      }).map((a) => a.id),
    ).toEqual(['w-2', 'w-3']);

    // Combined type + global unplaced filter
    expect(
      filterEditorArtworks(richArtworks, {
        artistId: '',
        kind: 'sculpture',
        unplacedOnly: true,
        getGlobalPlacedCount: getGlobal,
      }).map((a) => a.id),
    ).toEqual(['w-3']);
  });
});
