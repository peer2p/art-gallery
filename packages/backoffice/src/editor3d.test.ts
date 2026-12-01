import { describe, expect, it } from 'vitest';
import {
  buildArtworkPreviewSpec,
  filterArtworksByArtist,
  formatAngleDeg,
  isInheritedDecorationPlacement,
  pickInitialArtistId,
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
});
