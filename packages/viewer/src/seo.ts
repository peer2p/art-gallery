import type { ExhibitionListItem, ExhibitionPayload, PublicGallerist } from './types.js';

export interface ClientSeoMeta {
  title: string;
  description: string;
  canonicalUrl: string;
  robots: string;
  ogType: 'website' | 'article';
  ogSiteName: string;
  ogImageUrl: string;
  jsonLd?: Record<string, unknown>[];
}

function stripHtml(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function truncateDescription(text: string, maxLength = 160): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLength) return normalized;
  const slice = normalized.slice(0, maxLength - 1);
  const lastSpace = slice.lastIndexOf(' ');
  const cutoff = lastSpace > maxLength * 0.6 ? slice.slice(0, lastSpace) : slice;
  return `${cutoff.replace(/[,.;:\-–—\s]+$/, '')}…`;
}

function toAbsoluteUrl(origin: string, pathOrUrl: string): string {
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  const base = origin.replace(/\/+$/, '');
  const rel = pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`;
  return `${base}${rel}`;
}

export function formatClientExhibitionTitle(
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

export function buildClientHomepageSeo(
  gallerist: PublicGallerist | null,
  exhibitions: ExhibitionListItem[],
  origin: string,
  fallbackTitle: string,
  fallbackSubtitle: string,
): ClientSeoMeta {
  const base = origin.replace(/\/+$/, '');
  const seo = gallerist?.seoConfig ?? null;
  const galleryTitle = gallerist?.title?.trim() || fallbackTitle;
  const title = seo?.metaTitle?.trim() || galleryTitle;

  const rawDesc =
    seo?.metaDescription?.trim() ||
    gallerist?.subtitle?.trim() ||
    stripHtml(gallerist?.introHtml ?? '') ||
    fallbackSubtitle;
  const description = truncateDescription(rawDesc);

  const imagePath = gallerist?.seoOgImageUrl || gallerist?.logoUrl || '/og-image.png';
  const ogImageUrl = toAbsoluteUrl(base, imagePath);
  const canonicalUrl = `${base}/`;
  const indexingEnabled = seo?.indexingEnabled !== false;

  const jsonLd: Record<string, unknown>[] = [
    {
      '@context': 'https://schema.org',
      '@type': 'ArtGallery',
      name: galleryTitle,
      url: canonicalUrl,
      description,
      image: ogImageUrl,
      ...(gallerist?.contactEmail ? { email: gallerist.contactEmail } : {}),
      ...(gallerist?.contactPhone ? { telephone: gallerist.contactPhone } : {}),
      ...(gallerist?.address ? { address: gallerist.address } : {}),
      ...(gallerist?.openingHours ? { openingHours: gallerist.openingHours } : {}),
    },
  ];

  if (exhibitions.length > 0) {
    jsonLd.push({
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      name: galleryTitle,
      itemListElement: exhibitions.map((ex, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        url: toAbsoluteUrl(base, `/${ex.slug}`),
        name: ex.title,
      })),
    });
  }

  return {
    title,
    description,
    canonicalUrl,
    robots: indexingEnabled ? 'index, follow' : 'noindex, nofollow',
    ogType: 'website',
    ogSiteName: galleryTitle,
    ogImageUrl,
    jsonLd,
  };
}

export function buildClientExhibitionSeo(
  payload: ExhibitionPayload,
  origin: string,
  fallbackGalleryTitle: string,
): ClientSeoMeta {
  const base = origin.replace(/\/+$/, '');
  const ex = payload.exhibition;
  const gSeo = payload.galleristSeo ?? null;
  const exSeo = ex.seoConfig ?? null;
  const galleryTitle = gSeo?.title?.trim() || fallbackGalleryTitle;

  const title = exSeo?.metaTitle?.trim()
    ? exSeo.metaTitle.trim()
    : formatClientExhibitionTitle(ex.title, galleryTitle, gSeo?.titleTemplate);

  const rawDesc =
    exSeo?.metaDescription?.trim() ||
    stripHtml(ex.description) ||
    ex.subtitle.trim() ||
    title;
  const description = truncateDescription(rawDesc);

  const imagePath = ex.posterUrl || gSeo?.ogImageUrl || '/og-image.png';
  const ogImageUrl = toAbsoluteUrl(base, imagePath);
  const canonicalUrl = toAbsoluteUrl(base, `/${ex.slug}`);

  const allowIndex =
    gSeo?.indexingEnabled !== false &&
    (ex.visibility ?? 'public') === 'public' &&
    exSeo?.noIndex !== true;

  const eventLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'ExhibitionEvent',
    name: ex.title,
    description,
    url: canonicalUrl,
    image: ogImageUrl,
    eventAttendanceMode: 'https://schema.org/OnlineEventAttendanceMode',
    location: { '@type': 'VirtualLocation', url: canonicalUrl },
    organizer: { '@type': 'ArtGallery', name: galleryTitle, url: `${base}/` },
    ...(ex.startsAt ? { startDate: ex.startsAt } : {}),
    ...(ex.endsAt ? { endDate: ex.endsAt } : {}),
  };

  return {
    title,
    description,
    canonicalUrl,
    robots: allowIndex ? 'index, follow' : 'noindex, nofollow',
    ogType: 'article',
    ogSiteName: galleryTitle,
    ogImageUrl,
    jsonLd: [eventLd],
  };
}

function upsertMeta(doc: Document, attrName: 'name' | 'property', attrValue: string, content: string): void {
  let el = doc.head.querySelector<HTMLMetaElement>(`meta[${attrName}="${attrValue}"]`);
  if (!el) {
    el = doc.createElement('meta');
    el.setAttribute(attrName, attrValue);
    doc.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertCanonical(doc: Document, href: string): void {
  let el = doc.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!el) {
    el = doc.createElement('link');
    el.setAttribute('rel', 'canonical');
    doc.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

export function applyClientSeoHead(meta: ClientSeoMeta, doc: Document = document): void {
  if (!doc?.head) return;
  doc.title = meta.title;
  upsertMeta(doc, 'name', 'description', meta.description);
  upsertMeta(doc, 'name', 'robots', meta.robots);
  upsertCanonical(doc, meta.canonicalUrl);
  upsertMeta(doc, 'property', 'og:title', meta.title);
  upsertMeta(doc, 'property', 'og:description', meta.description);
  upsertMeta(doc, 'property', 'og:type', meta.ogType);
  upsertMeta(doc, 'property', 'og:url', meta.canonicalUrl);
  upsertMeta(doc, 'property', 'og:site_name', meta.ogSiteName);
  upsertMeta(doc, 'property', 'og:image', meta.ogImageUrl);
  upsertMeta(doc, 'name', 'twitter:title', meta.title);
  upsertMeta(doc, 'name', 'twitter:description', meta.description);
  upsertMeta(doc, 'name', 'twitter:image', meta.ogImageUrl);

  doc.head.querySelectorAll('script[type="application/ld+json"][data-ag-seo="true"]').forEach((node) => {
    node.remove();
  });
  for (const item of meta.jsonLd ?? []) {
    const script = doc.createElement('script');
    script.type = 'application/ld+json';
    script.setAttribute('data-ag-seo', 'true');
    script.textContent = JSON.stringify(item);
    doc.head.appendChild(script);
  }
}
