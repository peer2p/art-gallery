// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  applyClientSeoHead,
  buildClientExhibitionSeo,
  buildClientHomepageSeo,
  formatClientExhibitionTitle,
} from './seo.js';
import type { ExhibitionPayload, PublicGallerist } from './types.js';

describe('viewer client SEO head sync', () => {
  it('formats exhibition titles with or without template', () => {
    expect(formatClientExhibitionTitle('Solo Show', 'Galerie Nord', '%s | Galerie Nord')).toBe(
      'Solo Show | Galerie Nord',
    );
    expect(formatClientExhibitionTitle('Solo Show', 'Galerie Nord')).toBe('Solo Show — Galerie Nord');
  });

  it('builds homepage and exhibition SEO metadata and applies them to document.head without duplicates', () => {
    const gallerist: PublicGallerist = {
      id: 'g-1',
      title: 'Galerie Nord',
      subtitle: 'Contemporary 3D Art',
      ownerName: 'Clara Weber',
      introHtml: '<p>Welcome to Galerie Nord.</p>',
      logoUrl: '/api/assets/logo/file',
      contactEmail: 'info@example.com',
      contactPhone: null,
      address: null,
      openingHours: null,
      website: null,
      imprintHtml: '',
      themeConfig: {
        primaryColor: '#111111',
        accentColor: '#b45309',
        backgroundColor: '#faf9f6',
        surfaceColor: '#ffffff',
        textColor: '#18181b',
        buttonColor: '#e4e4e7',
        buttonTextColor: '#18181b',
        fontFamilyHeading: 'Georgia, serif',
        fontFamilyBody: 'sans-serif',
        borderRadiusPx: 8,
        customCss: '',
      },
      seoConfig: {
        metaTitle: 'Galerie Nord — Online Exhibitions',
        metaDescription: 'Curated 3D exhibitions.',
        indexingEnabled: true,
        socialLinks: [],
      },
      seoOgImageUrl: '/api/assets/og/file',
    };

    const homeMeta = buildClientHomepageSeo(
      gallerist,
      [],
      'https://gallery.example.com',
      'Fallback',
      'Fallback Sub',
    );
    applyClientSeoHead(homeMeta, document);

    expect(document.title).toBe('Galerie Nord — Online Exhibitions');
    expect(document.head.querySelector('meta[name="description"]')?.getAttribute('content')).toBe(
      'Curated 3D exhibitions.',
    );
    expect(document.head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(
      'https://gallery.example.com/',
    );
    expect(document.head.querySelector('meta[property="og:image"]')?.getAttribute('content')).toBe(
      'https://gallery.example.com/api/assets/og/file',
    );

    const payload = {
      exhibition: {
        id: 'ex-1',
        slug: 'summer-light',
        title: 'Summer Light',
        subtitle: 'Group Show',
        description: 'Exploring light in painting.',
        startsAt: null,
        endsAt: null,
        visibility: 'public',
        posterUrl: '/api/assets/poster/file',
        themeConfig: gallerist.themeConfig,
        sceneConfig: {
          ambientAudioPlaylist: [],
          ambientAudioVolume: 0.35,
          guidedTourEnabled: true,
          autostartTour: false,
          guidedTourSpeed: 1.2,
          guidedTourDwellSeconds: 5,
          tourOrderMode: 'room_clockwise',
        },
        seoConfig: {
          metaTitle: null,
          metaDescription: null,
          noIndex: false,
        },
      },
      galleristSeo: {
        title: 'Galerie Nord',
        titleTemplate: '%s | Galerie Nord',
        indexingEnabled: true,
        ogImageUrl: '/api/assets/og/file',
      },
      gallery: {
        id: 'gal-1',
        name: 'Main Hall',
        slug: 'main-hall',
        modelType: 'procedural',
        proceduralConfig: null,
        modelAssetUrl: null,
        modelMetadata: {
          spawnPosition: { x: 0, y: 1.65, z: 5 },
          spawnRotationY: Math.PI,
          wallMeshPrefix: 'wall_',
          floorMeshPrefix: 'floor_',
          colliderMeshPrefix: 'collider_',
        },
      },
      placements: [],
    } as ExhibitionPayload;

    const exMeta = buildClientExhibitionSeo(payload, 'https://gallery.example.com', '3D Art Gallery');
    applyClientSeoHead(exMeta, document);

    expect(document.title).toBe('Summer Light | Galerie Nord');
    expect(document.head.querySelectorAll('link[rel="canonical"]')).toHaveLength(1);
    expect(document.head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(
      'https://gallery.example.com/summer-light',
    );
    expect(document.head.querySelectorAll('script[type="application/ld+json"][data-ag-seo="true"]')).toHaveLength(1);
  });
});
