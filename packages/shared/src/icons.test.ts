import { describe, expect, it } from 'vitest';
import {
  ENTITY_ICON_MAP,
  getEntityIconName,
  getPropertyIconName,
  renderEntityIcon,
  renderIcon,
  renderPropertyIcon,
  type EntityIconKey,
} from './icons.js';

describe('shared lucide icon system', () => {
  it('renders valid inline SVG markup for Lucide icons', () => {
    const svg = renderIcon('palette', { size: 18, className: 'custom-cls' });
    expect(svg).toContain('<svg ');
    expect(svg).toContain('width="18"');
    expect(svg).toContain('height="18"');
    expect(svg).toContain('class="ag-icon custom-cls"');
    expect(svg).toContain('aria-hidden="true"');
  });

  it('provides a dedicated Lucide icon for every backoffice entity', () => {
    const entities: EntityIconKey[] = [
      'gallerists',
      'exhibitions',
      'galleries',
      'artists',
      'artworks',
      'frames',
      'pedestals',
      'decorations',
      'textures',
      'inquiries',
      'subscribers',
    ];
    for (const entity of entities) {
      expect(ENTITY_ICON_MAP[entity]).toBeTruthy();
      expect(getEntityIconName(entity)).toBe(ENTITY_ICON_MAP[entity]);
      expect(renderEntityIcon(entity)).toContain('<svg ');
    }
  });

  it('maps cross-cutting properties to identical consistent icons', () => {
    // Name / title / subtitle all share the same icon
    expect(getPropertyIconName('name')).toBe('type');
    expect(getPropertyIconName('title')).toBe('type');
    expect(getPropertyIconName('subtitle')).toBe('type');

    // Slugs share link icon
    expect(getPropertyIconName('slug')).toBe('link');

    // Dimensions share ruler icon
    expect(getPropertyIconName('widthCm')).toBe('ruler');
    expect(getPropertyIconName('heightCm')).toBe('ruler');
    expect(getPropertyIconName('depthCm')).toBe('ruler');
    expect(getPropertyIconName('widthMeters')).toBe('ruler');

    // Colors share palette icon
    expect(getPropertyIconName('canvasColor')).toBe('palette');
    expect(getPropertyIconName('albedoColor')).toBe('palette');
    expect(getPropertyIconName('matboardColor')).toBe('palette');

    // Email / status / year
    expect(getPropertyIconName('email')).toBe('mail');
    expect(getPropertyIconName('contactEmail')).toBe('mail');
    expect(getPropertyIconName('saleStatus')).toBe('badge-check');
    expect(getPropertyIconName('status')).toBe('badge-check');
    expect(getPropertyIconName('year')).toBe('calendar');

    expect(renderPropertyIcon('slug')).toContain('<svg ');
    expect(renderPropertyIcon('unmapped_custom_key')).toBe('');
  });
});
