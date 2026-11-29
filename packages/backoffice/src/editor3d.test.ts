import { describe, expect, it } from 'vitest';
import { filterArtworksByArtist, pickInitialArtistId, sortArtistsByName } from './editor3d.js';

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
});
