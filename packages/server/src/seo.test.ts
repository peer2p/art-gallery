import { describe, expect, it } from 'vitest';
import {
  buildExhibitionSeo,
  buildHomepageSeo,
  buildRobotsTxt,
  buildSitemapXml,
  formatExhibitionPageTitle,
  injectSeoIntoHtml,
  stripHtmlToText,
  toAbsoluteUrl,
  truncateMetaDescription,
} from './seo.js';

const BASE_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta property="og:title" content="3D Art Gallery" />
    <meta property="og:image" content="/og-image.png" />
    <meta name="twitter:card" content="summary_large_image" />
    <title>3D Art Gallery</title>
  </head>
  <body>
    <div id="app"></div>
  </body>
</html>`;

describe('server SEO helpers', () => {
  it('strips HTML tags and truncates meta descriptions cleanly', () => {
    expect(stripHtmlToText('<p>Hello <strong>World</strong> &amp; friends!</p>')).toBe('Hello World & friends!');
    const long = 'Contemporary art exhibitions exploring light, space, architecture, color, and modern sculpture across digital and physical spaces worldwide.';
    const truncated = truncateMetaDescription(long, 60);
    expect(truncated.length).toBeLessThanOrEqual(60);
    expect(truncated.endsWith('…')).toBe(true);
  });

  it('resolves absolute URLs and formats exhibition titles with template support', () => {
    expect(toAbsoluteUrl('https://gallery.example.com/', '/api/assets/1/file')).toBe(
      'https://gallery.example.com/api/assets/1/file',
    );
    expect(toAbsoluteUrl('https://gallery.example.com', 'https://cdn.example.com/img.png')).toBe(
      'https://cdn.example.com/img.png',
    );
    expect(formatExhibitionPageTitle('Light & Form', 'Atelier Nord', '%s | Atelier Nord')).toBe(
      'Light & Form | Atelier Nord',
    );
    expect(formatExhibitionPageTitle('Light & Form', 'Atelier Nord', null)).toBe('Light & Form — Atelier Nord');
  });

  it('builds homepage SEO metadata and ArtGallery + ItemList JSON-LD', () => {
    const seo = buildHomepageSeo({
      publicUrl: 'https://gallery.example.com',
      lang: 'de',
      gallerist: {
        title: 'Galerie Nord',
        subtitle: 'Zeitgenössische Kunst in 3D',
        ownerName: 'Clara Weber',
        introHtml: '<p>Willkommen in unserer digitalen Galerie.</p>',
        logoAssetId: '11111111-1111-4111-8111-111111111111',
        contactEmail: 'info@galerie-nord.de',
        contactPhone: '+49 40 123456',
        address: 'Elbstraße 10, Hamburg',
        openingHours: 'Di–Sa 11–18 Uhr',
        website: 'https://galerie-nord.de',
        seoConfig: {
          metaTitle: 'Galerie Nord — Virtuelle 3D-Kunstausstellungen',
          metaDescription: 'Erleben Sie kuratierte 3D-Ausstellungen zeitgenössischer Kunst.',
          titleTemplate: '%s | Galerie Nord',
          ogImageAssetId: '22222222-2222-4222-8222-222222222222',
          indexingEnabled: true,
          socialLinks: ['https://instagram.com/galerienord'],
          twitterHandle: 'galerienord',
        },
      },
      exhibitions: [
        {
          slug: 'licht-und-form',
          title: 'Licht & Form',
          subtitle: 'Herbstausstellung',
          description: 'Werke rund um Licht.',
          posterAssetId: null,
          startsAt: null,
          endsAt: null,
        },
      ],
    });

    expect(seo.title).toBe('Galerie Nord — Virtuelle 3D-Kunstausstellungen');
    expect(seo.canonicalUrl).toBe('https://gallery.example.com/');
    expect(seo.ogImageUrl).toBe('https://gallery.example.com/api/assets/22222222-2222-4222-8222-222222222222/file');
    expect(seo.robots).toBe('index, follow');
    expect(seo.twitterSite).toBe('@galerienord');
    expect(seo.jsonLd).toHaveLength(2);
    expect(seo.jsonLd[0]['@type']).toBe('ArtGallery');
    expect(seo.jsonLd[0].sameAs).toEqual(['https://galerie-nord.de', 'https://instagram.com/galerienord']);
    expect(seo.jsonLd[1]['@type']).toBe('ItemList');
  });

  it('builds exhibition SEO metadata with ExhibitionEvent, VisualArtwork, and noindex rules', () => {
    const seo = buildExhibitionSeo({
      publicUrl: 'https://gallery.example.com',
      lang: 'en',
      gallerist: {
        title: 'Atelier Nord',
        website: null,
        address: null,
        logoAssetId: null,
        seoConfig: {
          titleTemplate: '%s | Atelier Nord',
          indexingEnabled: true,
          socialLinks: [],
        },
      },
      exhibition: {
        slug: 'summer-light',
        title: 'Summer Light',
        subtitle: 'Curated paintings',
        description: 'An exploration of coastal light.',
        posterAssetId: '33333333-3333-4333-8333-333333333333',
        startsAt: '2026-06-01T10:00:00.000Z',
        endsAt: '2026-08-31T18:00:00.000Z',
        visibility: 'public',
        hidePrices: false,
        seoConfig: null,
      },
      artworks: [
        {
          title: 'Horizon I',
          description: 'Oil on linen.',
          year: '2025',
          medium: 'Oil on canvas',
          widthCm: 100,
          heightCm: 80,
          primaryAssetId: '44444444-4444-4444-8444-444444444444',
          saleStatus: 'for_sale',
          priceCents: 185000,
          currency: 'EUR',
          showPrice: true,
          artistName: 'Eva Lind',
        },
      ],
    });

    expect(seo.title).toBe('Summer Light | Atelier Nord');
    expect(seo.canonicalUrl).toBe('https://gallery.example.com/summer-light');
    expect(seo.ogImageUrl).toBe('https://gallery.example.com/api/assets/33333333-3333-4333-8333-333333333333/file');
    expect(seo.robots).toBe('index, follow');

    const eventLd = seo.jsonLd[0];
    expect(eventLd['@type']).toBe('ExhibitionEvent');
    const featured = eventLd.workFeatured as Array<Record<string, unknown>>;
    expect(featured).toHaveLength(1);
    expect(featured[0].name).toBe('Horizon I');
    expect((featured[0].offers as Record<string, unknown>).price).toBe('1850.00');

    const unlistedSeo = buildExhibitionSeo({
      publicUrl: 'https://gallery.example.com',
      lang: 'en',
      gallerist: null,
      exhibition: {
        slug: 'private-preview',
        title: 'Private Preview',
        subtitle: '',
        description: '',
        posterAssetId: null,
        startsAt: null,
        endsAt: null,
        visibility: 'unlisted',
        hidePrices: true,
        seoConfig: null,
      },
      artworks: [],
    });
    expect(unlistedSeo.robots).toBe('noindex, nofollow');
  });

  it('injects SEO head tags cleanly without duplicating static tags and escapes script sequences', () => {
    const seo = buildHomepageSeo({
      publicUrl: 'https://gallery.example.com',
      lang: 'de',
      gallerist: {
        title: 'Galerie </script><script>alert(1)</script>',
        subtitle: 'Moderne Kunst',
        ownerName: null,
        introHtml: '',
        logoAssetId: null,
        contactEmail: null,
        contactPhone: null,
        address: null,
        openingHours: null,
        website: null,
        seoConfig: null,
      },
      exhibitions: [],
    });

    const html = injectSeoIntoHtml(BASE_HTML, seo);
    expect(html).toContain('<html lang="de">');
    expect(html.match(/<title>/g)).toHaveLength(1);
    expect(html.match(/property="og:title"/g)).toHaveLength(1);
    expect(html.match(/property="og:image"/g)).toHaveLength(1);
    expect(html).toContain('<link rel="canonical" href="https://gallery.example.com/" />');
    expect(html).toContain('<script type="application/ld+json">');
    expect(html).not.toContain('</script><script>alert(1)');
    expect(html).toContain('<noscript>');
  });

  it('generates robots.txt and sitemap.xml correctly', () => {
    const allowedRobots = buildRobotsTxt('https://gallery.example.com/', true);
    expect(allowedRobots).toContain('Disallow: /backoffice');
    expect(allowedRobots).toContain('Disallow: /artist');
    expect(allowedRobots).toContain('Sitemap: https://gallery.example.com/sitemap.xml');

    const blockedRobots = buildRobotsTxt('https://gallery.example.com', false);
    expect(blockedRobots).toBe('User-agent: *\nDisallow: /\n');

    const sitemap = buildSitemapXml('https://gallery.example.com', [
      { loc: '/', lastmod: '2026-06-01T00:00:00.000Z', changefreq: 'weekly', priority: '1.0' },
      { loc: '/light-and-form', lastmod: '2026-06-02T12:00:00.000Z', changefreq: 'weekly', priority: '0.9' },
    ]);
    expect(sitemap).toContain('<loc>https://gallery.example.com/</loc>');
    expect(sitemap).toContain('<loc>https://gallery.example.com/light-and-form</loc>');
    expect(sitemap).toContain('<lastmod>2026-06-02T12:00:00.000Z</lastmod>');
  });
});
