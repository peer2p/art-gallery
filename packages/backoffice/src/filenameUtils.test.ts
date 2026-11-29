import { describe, expect, it } from 'vitest';
import { stripFileExtension, toArtworkSlug } from './filenameUtils.js';

describe('@art-gallery/backoffice filenameUtils', () => {
  it('strips file extensions cleanly while handling multi-dot names and paths', () => {
    expect(stripFileExtension('Sonnenaufgang_2026.png')).toBe('Sonnenaufgang_2026');
    expect(stripFileExtension('my.painting.v2.jpg')).toBe('my.painting.v2');
    expect(stripFileExtension('/uploads/bronze-torso.glb')).toBe('bronze-torso');
    expect(stripFileExtension('C:\\art\\Studie 04.webp')).toBe('Studie 04');
    expect(stripFileExtension('no-extension')).toBe('no-extension');
    expect(stripFileExtension('.hidden')).toBe('.hidden');
  });

  it('derives valid lowercase slugs including German umlauts', () => {
    expect(toArtworkSlug('Blühende Gärten #12')).toBe('bluehende-gaerten-12');
    expect(toArtworkSlug('Weiß & Öl — Studie 01')).toBe('weiss-oel-studie-01');
    expect(toArtworkSlug('Sonnenaufgang_2026')).toBe('sonnenaufgang-2026');
  });
});
