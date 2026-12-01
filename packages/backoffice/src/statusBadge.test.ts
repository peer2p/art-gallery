import { describe, expect, it } from 'vitest';
import { createTranslator } from '@art-gallery/shared';
import { renderCountBadge, renderPlacementBadge, renderStatusBadge } from './statusBadge.js';

describe('statusBadge', () => {
  const tEn = createTranslator('en');
  const tDe = createTranslator('de');

  it('renders localized status badges with semantic tones for all status kinds', () => {
    expect(renderStatusBadge('exhibition', 'published', tEn)).toBe(
      '<span class="bo-badge bo-badge--success">Published</span>',
    );
    expect(renderStatusBadge('exhibition', 'draft', tDe)).toBe(
      '<span class="bo-badge bo-badge--neutral">Entwurf</span>',
    );
    expect(renderStatusBadge('sale', 'reserved', tEn)).toBe(
      '<span class="bo-badge bo-badge--warning">Reserved</span>',
    );
    expect(renderStatusBadge('sale', 'sold', tEn)).toBe(
      '<span class="bo-badge bo-badge--danger">Sold</span>',
    );
    expect(renderStatusBadge('inquiry', 'new', tDe)).toBe(
      '<span class="bo-badge bo-badge--info">Neu</span>',
    );
    expect(renderStatusBadge('subscriber', 'confirmed', tDe)).toBe(
      '<span class="bo-badge bo-badge--success">Bestätigt</span>',
    );
    expect(renderStatusBadge('active', true, tEn)).toBe(
      '<span class="bo-badge bo-badge--success">Active</span>',
    );
    expect(renderStatusBadge('active', false, tEn)).toBe(
      '<span class="bo-badge bo-badge--neutral">Inactive</span>',
    );
  });

  it('falls back to a neutral badge for unknown values', () => {
    expect(renderStatusBadge('inquiry', 'custom_state', tEn)).toBe(
      '<span class="bo-badge bo-badge--neutral">custom_state</span>',
    );
  });

  it('renders placement badges for placed and unplaced artworks', () => {
    expect(renderPlacementBadge(2, tEn)).toContain('bo-badge--success');
    expect(renderPlacementBadge(0, tEn)).toContain('bo-badge--neutral');
  });

  it('renders count badges for list totals', () => {
    expect(renderCountBadge(42)).toBe('<span class="bo-badge bo-badge--count">42</span>');
    expect(renderCountBadge(-3)).toBe('<span class="bo-badge bo-badge--count">0</span>');
  });
});
