import { and, desc, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  resolveLocale,
  type ExhibitionSeoConfig,
  type GalleristSeoConfig,
  type SupportedLocale,
} from '@art-gallery/shared';
import type { AppConfig } from './config.js';
import type { Database } from './db/index.js';
import {
  artists,
  artworks,
  exhibitionPlacements,
  exhibitions,
  gallerists,
} from './db/schema.js';

export interface SeoHeadPayload {
  lang: SupportedLocale;
  title: string;
  description: string;
  canonicalUrl: string;
  robots: string;
  ogType: 'website' | 'article';
  ogSiteName: string;
  ogImageUrl: string;
  ogLocale: string;
  twitterCard: 'summary_large_image' | 'summary';
  twitterSite?: string | null;
  jsonLd: Record<string, unknown>[];
  noscriptHtml?: string;
}

export interface SitemapEntry {
  loc: string;
  lastmod?: Date | string | null;
  changefreq?: 'daily' | 'weekly' | 'monthly';
  priority?: string;
}

export interface HomepageSeoInput {
  publicUrl: string;
  lang: SupportedLocale;
  gallerist: {
    title: string;
    subtitle: string;
    ownerName: string | null;
    introHtml: string;
    logoAssetId: string | null;
    contactEmail: string | null;
    contactPhone: string | null;
    address: string | null;
    openingHours: string | null;
    website: string | null;
    seoConfig: GalleristSeoConfig | null;
  } | null;
  exhibitions: Array<{
    slug: string;
    title: string;
    subtitle: string;
    description: string;
    posterAssetId: string | null;
    startsAt: Date | string | null;
    endsAt: Date | string | null;
  }>;
}

export interface ExhibitionSeoArtwork {
  title: string;
  description: string;
  year: string | null;
  medium: string | null;
  widthCm: number;
  heightCm: number;
  primaryAssetId: string;
  saleStatus: string;
  priceCents: number | null;
  currency: string;
  showPrice: boolean;
  artistName: string | null;
}

export interface ExhibitionSeoInput {
  publicUrl: string;
  lang: SupportedLocale;
  gallerist: {
    title: string;
    website: string | null;
    address: string | null;
    logoAssetId: string | null;
    seoConfig: GalleristSeoConfig | null;
  } | null;
  exhibition: {
    slug: string;
    title: string;
    subtitle: string;
    description: string;
    posterAssetId: string | null;
    startsAt: Date | string | null;
    endsAt: Date | string | null;
    visibility: 'public' | 'unlisted' | 'password';
    hidePrices: boolean;
    seoConfig: ExhibitionSeoConfig | null;
  };
  artworks: ExhibitionSeoArtwork[];
}

export function escapeHtmlAttr(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function escapeXml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

export function stripHtmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export function truncateMetaDescription(text: string, maxLength = 160): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLength) return normalized;
  const slice = normalized.slice(0, Math.max(0, maxLength - 1));
  const lastSpace = slice.lastIndexOf(' ');
  const cutoff = lastSpace > maxLength * 0.6 ? slice.slice(0, lastSpace) : slice;
  return `${cutoff.replace(/[,.;:\-–—\s]+$/, '')}…`;
}

export function normalizeBaseUrl(publicUrl: string): string {
  return publicUrl.replace(/\/+$/, '');
}

export function toAbsoluteUrl(publicUrl: string, pathOrUrl: string): string {
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  const base = normalizeBaseUrl(publicUrl);
  const rel = pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`;
  return `${base}${rel}`;
}

export function formatExhibitionPageTitle(
  exhibitionTitle: string,
  galleryTitle: string,
  template?: string | null,
): string {
  const cleanTitle = exhibitionTitle.trim();
  const cleanGallery = galleryTitle.trim();
  const cleanTemplate = template?.trim();
  if (cleanTemplate && cleanTemplate.includes('%s')) {
    return cleanTemplate.replaceAll('%s', cleanTitle);
  }
  if (cleanGallery && cleanGallery.toLowerCase() !== cleanTitle.toLowerCase()) {
    return `${cleanTitle} — ${cleanGallery}`;
  }
  return cleanTitle;
}

function normalizeTwitterHandle(handle?: string | null): string | null {
  const trimmed = handle?.trim();
  if (!trimmed) return null;
  return trimmed.startsWith('@') ? trimmed : `@${trimmed}`;
}

function toIsoDate(value: Date | string | null | undefined): string | undefined {
  if (!value) return undefined;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

export function buildHomepageSeo(input: HomepageSeoInput): SeoHeadPayload {
  const base = normalizeBaseUrl(input.publicUrl);
  const seo = input.gallerist?.seoConfig ?? null;
  const galleryTitle = input.gallerist?.title?.trim() || '3D Art Gallery';
  const title = seo?.metaTitle?.trim() || galleryTitle;

  const fallbackDesc =
    input.gallerist?.subtitle?.trim() ||
    stripHtmlToText(input.gallerist?.introHtml ?? '') ||
    (input.lang === 'de'
      ? `Entdecken Sie virtuelle 3D-Kunstausstellungen von ${galleryTitle}.`
      : `Explore interactive 3D art exhibitions by ${galleryTitle}.`);
  const description = truncateMetaDescription(seo?.metaDescription?.trim() || fallbackDesc);

  const imagePath = seo?.ogImageAssetId
    ? `/api/assets/${seo.ogImageAssetId}/file`
    : input.gallerist?.logoAssetId
      ? `/api/assets/${input.gallerist.logoAssetId}/file`
      : '/og-image.png';
  const ogImageUrl = toAbsoluteUrl(base, imagePath);
  const indexingEnabled = seo?.indexingEnabled !== false;
  const canonicalUrl = `${base}/`;

  const artGalleryLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'ArtGallery',
    name: galleryTitle,
    url: canonicalUrl,
    description,
    image: ogImageUrl,
  };

  if (input.gallerist?.logoAssetId) {
    artGalleryLd.logo = toAbsoluteUrl(base, `/api/assets/${input.gallerist.logoAssetId}/file`);
  }
  if (input.gallerist?.contactEmail) {
    artGalleryLd.email = input.gallerist.contactEmail;
  }
  if (input.gallerist?.contactPhone) {
    artGalleryLd.telephone = input.gallerist.contactPhone;
  }
  if (input.gallerist?.address) {
    artGalleryLd.address = input.gallerist.address;
  }
  if (input.gallerist?.openingHours) {
    artGalleryLd.openingHours = input.gallerist.openingHours;
  }
  if (input.gallerist?.ownerName) {
    artGalleryLd.founder = { '@type': 'Person', name: input.gallerist.ownerName };
  }
  const sameAs = [
    ...(input.gallerist?.website ? [input.gallerist.website] : []),
    ...(seo?.socialLinks ?? []),
  ].filter(Boolean);
  if (sameAs.length > 0) {
    artGalleryLd.sameAs = [...new Set(sameAs)];
  }

  const jsonLd: Record<string, unknown>[] = [artGalleryLd];

  if (input.exhibitions.length > 0) {
    jsonLd.push({
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      name: galleryTitle,
      itemListElement: input.exhibitions.map((ex, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        url: toAbsoluteUrl(base, `/${ex.slug}`),
        name: ex.title,
      })),
    });
  }

  const exhibitionListHtml = input.exhibitions
    .map(
      (ex) =>
        `<li><a href="/${escapeHtmlAttr(ex.slug)}">${escapeHtmlAttr(ex.title)}</a>${
          ex.subtitle ? ` — ${escapeHtmlAttr(ex.subtitle)}` : ''
        }</li>`,
    )
    .join('');

  const noscriptHtml = `<main><h1>${escapeHtmlAttr(galleryTitle)}</h1><p>${escapeHtmlAttr(description)}</p>${
    exhibitionListHtml ? `<ul>${exhibitionListHtml}</ul>` : ''
  }</main>`;

  return {
    lang: input.lang,
    title,
    description,
    canonicalUrl,
    robots: indexingEnabled ? 'index, follow' : 'noindex, nofollow',
    ogType: 'website',
    ogSiteName: galleryTitle,
    ogImageUrl,
    ogLocale: input.lang === 'de' ? 'de_DE' : 'en_US',
    twitterCard: 'summary_large_image',
    twitterSite: normalizeTwitterHandle(seo?.twitterHandle),
    jsonLd,
    noscriptHtml,
  };
}

export function buildExhibitionSeo(input: ExhibitionSeoInput): SeoHeadPayload {
  const base = normalizeBaseUrl(input.publicUrl);
  const gSeo = input.gallerist?.seoConfig ?? null;
  const exSeo = input.exhibition.seoConfig ?? null;
  const galleryTitle = input.gallerist?.title?.trim() || '3D Art Gallery';

  const title = exSeo?.metaTitle?.trim()
    ? exSeo.metaTitle.trim()
    : formatExhibitionPageTitle(input.exhibition.title, galleryTitle, gSeo?.titleTemplate);

  const rawDesc =
    exSeo?.metaDescription?.trim() ||
    stripHtmlToText(input.exhibition.description) ||
    input.exhibition.subtitle.trim() ||
    (input.lang === 'de'
      ? `Virtuelle 3D-Ausstellung „${input.exhibition.title}“ in ${galleryTitle}.`
      : `Virtual 3D exhibition "${input.exhibition.title}" at ${galleryTitle}.`);
  const description = truncateMetaDescription(rawDesc);

  const imagePath = input.exhibition.posterAssetId
    ? `/api/assets/${input.exhibition.posterAssetId}/file`
    : gSeo?.ogImageAssetId
      ? `/api/assets/${gSeo.ogImageAssetId}/file`
      : input.gallerist?.logoAssetId
        ? `/api/assets/${input.gallerist.logoAssetId}/file`
        : '/og-image.png';
  const ogImageUrl = toAbsoluteUrl(base, imagePath);
  const canonicalUrl = toAbsoluteUrl(base, `/${input.exhibition.slug}`);

  const allowIndex =
    gSeo?.indexingEnabled !== false &&
    input.exhibition.visibility === 'public' &&
    exSeo?.noIndex !== true;

  const eventLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'ExhibitionEvent',
    name: input.exhibition.title,
    description,
    url: canonicalUrl,
    image: ogImageUrl,
    eventAttendanceMode: 'https://schema.org/OnlineEventAttendanceMode',
    location: {
      '@type': 'VirtualLocation',
      url: canonicalUrl,
    },
    organizer: {
      '@type': 'ArtGallery',
      name: galleryTitle,
      url: `${base}/`,
    },
  };

  const startDate = toIsoDate(input.exhibition.startsAt);
  const endDate = toIsoDate(input.exhibition.endsAt);
  if (startDate) eventLd.startDate = startDate;
  if (endDate) eventLd.endDate = endDate;

  if (input.artworks.length > 0) {
    eventLd.workFeatured = input.artworks.slice(0, 50).map((work) => {
      const workLd: Record<string, unknown> = {
        '@type': 'VisualArtwork',
        name: work.title,
        image: toAbsoluteUrl(base, `/api/assets/${work.primaryAssetId}/file`),
      };
      if (work.artistName) {
        workLd.creator = { '@type': 'Person', name: work.artistName };
      }
      if (work.medium) workLd.artMedium = work.medium;
      if (work.year) workLd.dateCreated = work.year;
      if (work.description) {
        workLd.description = truncateMetaDescription(stripHtmlToText(work.description), 240);
      }
      if (
        !input.exhibition.hidePrices &&
        work.showPrice &&
        work.saleStatus === 'for_sale' &&
        typeof work.priceCents === 'number'
      ) {
        workLd.offers = {
          '@type': 'Offer',
          price: (work.priceCents / 100).toFixed(2),
          priceCurrency: work.currency,
          availability: 'https://schema.org/InStock',
          url: canonicalUrl,
        };
      }
      return workLd;
    });
  }

  const worksHtml = input.artworks
    .map(
      (work) =>
        `<li><strong>${escapeHtmlAttr(work.title)}</strong>${
          work.artistName ? ` — ${escapeHtmlAttr(work.artistName)}` : ''
        }${work.year ? ` (${escapeHtmlAttr(work.year)})` : ''}${
          work.medium ? `, ${escapeHtmlAttr(work.medium)}` : ''
        }</li>`,
    )
    .join('');

  const noscriptHtml = `<main><h1>${escapeHtmlAttr(input.exhibition.title)}</h1>${
    input.exhibition.subtitle ? `<p>${escapeHtmlAttr(input.exhibition.subtitle)}</p>` : ''
  }<p>${escapeHtmlAttr(description)}</p>${worksHtml ? `<ul>${worksHtml}</ul>` : ''}<p><a href="/">${escapeHtmlAttr(galleryTitle)}</a></p></main>`;

  return {
    lang: input.lang,
    title,
    description,
    canonicalUrl,
    robots: allowIndex ? 'index, follow' : 'noindex, nofollow',
    ogType: 'article',
    ogSiteName: galleryTitle,
    ogImageUrl,
    ogLocale: input.lang === 'de' ? 'de_DE' : 'en_US',
    twitterCard: 'summary_large_image',
    twitterSite: normalizeTwitterHandle(gSeo?.twitterHandle),
    jsonLd: [eventLd],
    noscriptHtml,
  };
}

export function injectSeoIntoHtml(html: string, seo: SeoHeadPayload): string {
  let result = html.replace(/<html\b[^>]*lang="[^"]*"/i, `<html lang="${seo.lang}"`);

  // Strip static SEO/social tags so we don't emit duplicates
  result = result
    .replace(/<title>[\s\S]*?<\/title>\s*/gi, '')
    .replace(/<meta\s+name="(?:description|robots|twitter:[^"]*)"[^>]*>\s*/gi, '')
    .replace(/<meta\s+property="og:[^"]*"[^>]*>\s*/gi, '')
    .replace(/<link\s+rel="canonical"[^>]*>\s*/gi, '')
    .replace(/<script\s+type="application\/ld\+json">[\s\S]*?<\/script>\s*/gi, '');

  const headLines: string[] = [
    `<title>${escapeHtmlAttr(seo.title)}</title>`,
    `<meta name="description" content="${escapeHtmlAttr(seo.description)}" />`,
    `<meta name="robots" content="${escapeHtmlAttr(seo.robots)}" />`,
    `<link rel="canonical" href="${escapeHtmlAttr(seo.canonicalUrl)}" />`,
    `<meta property="og:title" content="${escapeHtmlAttr(seo.title)}" />`,
    `<meta property="og:description" content="${escapeHtmlAttr(seo.description)}" />`,
    `<meta property="og:type" content="${seo.ogType}" />`,
    `<meta property="og:url" content="${escapeHtmlAttr(seo.canonicalUrl)}" />`,
    `<meta property="og:site_name" content="${escapeHtmlAttr(seo.ogSiteName)}" />`,
    `<meta property="og:locale" content="${escapeHtmlAttr(seo.ogLocale)}" />`,
    `<meta property="og:image" content="${escapeHtmlAttr(seo.ogImageUrl)}" />`,
    `<meta name="twitter:card" content="${seo.twitterCard}" />`,
    `<meta name="twitter:title" content="${escapeHtmlAttr(seo.title)}" />`,
    `<meta name="twitter:description" content="${escapeHtmlAttr(seo.description)}" />`,
    `<meta name="twitter:image" content="${escapeHtmlAttr(seo.ogImageUrl)}" />`,
  ];

  if (seo.twitterSite) {
    headLines.push(`<meta name="twitter:site" content="${escapeHtmlAttr(seo.twitterSite)}" />`);
  }

  for (const item of seo.jsonLd) {
    const safeJson = JSON.stringify(item).replace(/</g, '\\u003c');
    headLines.push(`<script type="application/ld+json">${safeJson}</script>`);
  }

  const headBlock = `    ${headLines.join('\n    ')}\n  </head>`;
  result = result.replace(/<\/head>/i, headBlock);

  if (seo.noscriptHtml) {
    result = result.replace(
      /<div id="app"><\/div>/i,
      `<div id="app"></div>\n    <noscript>${seo.noscriptHtml}</noscript>`,
    );
  }

  return result;
}

export function buildRobotsTxt(publicUrl: string, indexingEnabled: boolean): string {
  const base = normalizeBaseUrl(publicUrl);
  if (!indexingEnabled) {
    return ['User-agent: *', 'Disallow: /', ''].join('\n');
  }
  return [
    'User-agent: *',
    'Allow: /',
    'Disallow: /backoffice',
    'Disallow: /backoffice/',
    'Disallow: /artist',
    'Disallow: /artist/',
    'Disallow: /api/',
    '',
    `Sitemap: ${base}/sitemap.xml`,
    '',
  ].join('\n');
}

export function buildSitemapXml(publicUrl: string, entries: SitemapEntry[]): string {
  const base = normalizeBaseUrl(publicUrl);
  const urlsXml = entries
    .map((entry) => {
      const loc = escapeXml(toAbsoluteUrl(base, entry.loc));
      const lastmod = toIsoDate(entry.lastmod);
      const lines = ['  <url>', `    <loc>${loc}</loc>`];
      if (lastmod) lines.push(`    <lastmod>${lastmod}</lastmod>`);
      if (entry.changefreq) lines.push(`    <changefreq>${entry.changefreq}</changefreq>`);
      if (entry.priority) lines.push(`    <priority>${entry.priority}</priority>`);
      lines.push('  </url>');
      return lines.join('\n');
    })
    .join('\n');

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    urlsXml,
    '</urlset>',
    '',
  ].join('\n');
}

export async function renderSeoViewerHtml(
  db: Database,
  config: AppConfig,
  baseHtml: string,
  requestPath: string,
  acceptLanguage?: string,
): Promise<{ html: string; statusCode: number; robotsHeader?: string }> {
  const lang = resolveLocale(acceptLanguage);
  const cleanPath = requestPath.split('?')[0].replace(/\/+$/, '') || '/';

  const [galleristRow] = await db.select().from(gallerists).limit(1);

  if (cleanPath === '/') {
    const pubExhibitions = await db
      .select({
        slug: exhibitions.slug,
        title: exhibitions.title,
        subtitle: exhibitions.subtitle,
        description: exhibitions.description,
        posterAssetId: exhibitions.posterAssetId,
        startsAt: exhibitions.startsAt,
        endsAt: exhibitions.endsAt,
      })
      .from(exhibitions)
      .where(and(eq(exhibitions.status, 'published'), eq(exhibitions.visibility, 'public')))
      .orderBy(desc(exhibitions.isFeatured), desc(exhibitions.startsAt), desc(exhibitions.createdAt));

    const seo = buildHomepageSeo({
      publicUrl: config.PUBLIC_URL,
      lang,
      gallerist: galleristRow
        ? {
            title: galleristRow.title,
            subtitle: galleristRow.subtitle,
            ownerName: galleristRow.ownerName,
            introHtml: galleristRow.introHtml,
            logoAssetId: galleristRow.logoAssetId,
            contactEmail: galleristRow.contactEmail,
            contactPhone: galleristRow.contactPhone,
            address: galleristRow.address,
            openingHours: galleristRow.openingHours,
            website: galleristRow.website,
            seoConfig: galleristRow.seoConfig ?? null,
          }
        : null,
      exhibitions: pubExhibitions,
    });

    return {
      html: injectSeoIntoHtml(baseHtml, seo),
      statusCode: 200,
      robotsHeader: seo.robots,
    };
  }

  const slug = cleanPath.slice(1);
  if (slug.includes('/')) {
    return buildNotFoundHtml(config, baseHtml, lang, galleristRow?.title ?? '3D Art Gallery', cleanPath);
  }

  const [exhibition] = await db
    .select()
    .from(exhibitions)
    .where(and(eq(exhibitions.slug, slug), eq(exhibitions.status, 'published')))
    .limit(1);

  if (!exhibition) {
    return buildNotFoundHtml(config, baseHtml, lang, galleristRow?.title ?? '3D Art Gallery', cleanPath);
  }

  const placementRows = await db
    .select({ artworkId: exhibitionPlacements.artworkId })
    .from(exhibitionPlacements)
    .where(eq(exhibitionPlacements.exhibitionId, exhibition.id));

  const artworkIds = [...new Set(placementRows.map((p) => p.artworkId))];
  const artworkRows = artworkIds.length
    ? await db.select().from(artworks).where(inArray(artworks.id, artworkIds))
    : [];

  const artistIds = [...new Set(artworkRows.map((a) => a.artistId))];
  const artistRows = artistIds.length
    ? await db.select({ id: artists.id, name: artists.name }).from(artists).where(inArray(artists.id, artistIds))
    : [];
  const artistNameById = new Map(artistRows.map((a) => [a.id, a.name]));

  const seo = buildExhibitionSeo({
    publicUrl: config.PUBLIC_URL,
    lang,
    gallerist: galleristRow
      ? {
          title: galleristRow.title,
          website: galleristRow.website,
          address: galleristRow.address,
          logoAssetId: galleristRow.logoAssetId,
          seoConfig: galleristRow.seoConfig ?? null,
        }
      : null,
    exhibition: {
      slug: exhibition.slug,
      title: exhibition.title,
      subtitle: exhibition.subtitle,
      description: exhibition.description,
      posterAssetId: exhibition.posterAssetId,
      startsAt: exhibition.startsAt,
      endsAt: exhibition.endsAt,
      visibility: exhibition.visibility,
      hidePrices: exhibition.hidePrices,
      seoConfig: exhibition.seoConfig ?? null,
    },
    artworks: artworkRows.map((work) => ({
      title: work.title,
      description: work.description,
      year: work.year,
      medium: work.medium,
      widthCm: work.widthCm,
      heightCm: work.heightCm,
      primaryAssetId: work.primaryAssetId,
      saleStatus: work.saleStatus,
      priceCents: work.priceCents,
      currency: work.currency,
      showPrice: work.showPrice,
      artistName: artistNameById.get(work.artistId) ?? null,
    })),
  });

  return {
    html: injectSeoIntoHtml(baseHtml, seo),
    statusCode: 200,
    robotsHeader: seo.robots,
  };
}

function buildNotFoundHtml(
  config: AppConfig,
  baseHtml: string,
  lang: SupportedLocale,
  galleryTitle: string,
  cleanPath: string,
): { html: string; statusCode: number; robotsHeader: string } {
  const base = normalizeBaseUrl(config.PUBLIC_URL);
  const notFoundTitle = lang === 'de' ? `Seite nicht gefunden — ${galleryTitle}` : `Page not found — ${galleryTitle}`;
  const notFoundDesc =
    lang === 'de'
      ? 'Die angeforderte Ausstellung wurde nicht gefunden.'
      : 'The requested exhibition could not be found.';

  const seo: SeoHeadPayload = {
    lang,
    title: notFoundTitle,
    description: notFoundDesc,
    canonicalUrl: toAbsoluteUrl(base, cleanPath),
    robots: 'noindex, nofollow',
    ogType: 'website',
    ogSiteName: galleryTitle,
    ogImageUrl: toAbsoluteUrl(base, '/og-image.png'),
    ogLocale: lang === 'de' ? 'de_DE' : 'en_US',
    twitterCard: 'summary',
    jsonLd: [],
  };

  return {
    html: injectSeoIntoHtml(baseHtml, seo),
    statusCode: 404,
    robotsHeader: 'noindex, nofollow',
  };
}

export function registerSeoRoutes(app: FastifyInstance, db: Database, config: AppConfig): void {
  app.get('/robots.txt', async (_request, reply) => {
    const [galleristRow] = await db
      .select({ seoConfig: gallerists.seoConfig })
      .from(gallerists)
      .limit(1);

    const indexingEnabled = galleristRow?.seoConfig?.indexingEnabled !== false;
    const body = buildRobotsTxt(config.PUBLIC_URL, indexingEnabled);
    return reply
      .header('Cache-Control', 'public, max-age=300')
      .type('text/plain; charset=utf-8')
      .send(body);
  });

  app.get('/sitemap.xml', async (_request, reply) => {
    const [galleristRow] = await db
      .select({
        updatedAt: gallerists.updatedAt,
        seoConfig: gallerists.seoConfig,
      })
      .from(gallerists)
      .limit(1);

    const indexingEnabled = galleristRow?.seoConfig?.indexingEnabled !== false;
    if (!indexingEnabled) {
      return reply
        .header('Cache-Control', 'public, max-age=300')
        .type('application/xml; charset=utf-8')
        .send(buildSitemapXml(config.PUBLIC_URL, []));
    }

    const pubExhibitions = await db
      .select({
        slug: exhibitions.slug,
        updatedAt: exhibitions.updatedAt,
        isFeatured: exhibitions.isFeatured,
        seoConfig: exhibitions.seoConfig,
      })
      .from(exhibitions)
      .where(and(eq(exhibitions.status, 'published'), eq(exhibitions.visibility, 'public')))
      .orderBy(desc(exhibitions.isFeatured), desc(exhibitions.updatedAt));

    const entries: SitemapEntry[] = [
      {
        loc: '/',
        lastmod: galleristRow?.updatedAt ?? null,
        changefreq: 'weekly',
        priority: '1.0',
      },
      ...pubExhibitions
        .filter((ex) => ex.seoConfig?.noIndex !== true)
        .map((ex) => ({
          loc: `/${ex.slug}`,
          lastmod: ex.updatedAt,
          changefreq: 'weekly' as const,
          priority: ex.isFeatured ? '0.9' : '0.8',
        })),
    ];

    const xml = buildSitemapXml(config.PUBLIC_URL, entries);
    return reply
      .header('Cache-Control', 'public, max-age=300')
      .type('application/xml; charset=utf-8')
      .send(xml);
  });
}
