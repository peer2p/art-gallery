import type { Database } from './index.js';
import {
  artists,
  artworks,
  assets,
  decorations,
  exhibitionPlacements,
  exhibitions,
  frames,
  galleries,
  gallerists,
  pedestals,
} from './schema.js';
import type { StorageService } from '../storage.js';

export interface SeedResult {
  seeded: boolean;
  reason?: 'already_initialized';
  exhibitionSlug?: string;
}

/**
 * Generates a refined modernist SVG composition for the initial starter artworks and poster.
 */
export function createStarterArtworkSvg(variant: 'horizon' | 'night' | 'bronze' | 'poster'): Buffer {
  let svg: string;

  if (variant === 'horizon') {
    svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1400" height="1000" viewBox="0 0 1400 1000">
  <defs>
    <linearGradient id="sky" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#1b365d"/>
      <stop offset="55%" stop-color="#335c81"/>
      <stop offset="100%" stop-color="#c97b53"/>
    </linearGradient>
    <linearGradient id="earth" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#e8c39e"/>
      <stop offset="100%" stop-color="#b85d3b"/>
    </linearGradient>
  </defs>
  <rect width="1400" height="1000" fill="#f3ede2"/>
  <rect x="64" y="64" width="1272" height="540" fill="url(#sky)"/>
  <circle cx="980" cy="310" r="148" fill="#f6e4c8" fill-opacity="0.88"/>
  <rect x="64" y="604" width="1272" height="332" fill="url(#earth)"/>
  <rect x="210" y="210" width="320" height="580" fill="#132238" fill-opacity="0.34"/>
  <line x1="64" y1="604" x2="1336" y2="604" stroke="#faf6ef" stroke-width="6" stroke-opacity="0.72"/>
  <rect x="64" y="64" width="1272" height="872" fill="none" stroke="#1b365d" stroke-opacity="0.16" stroke-width="4"/>
</svg>`;
  } else if (variant === 'night') {
    svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1300" viewBox="0 0 1000 1300">
  <defs>
    <linearGradient id="nocturne" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#0f172a"/>
      <stop offset="65%" stop-color="#1e293b"/>
      <stop offset="100%" stop-color="#0b1120"/>
    </linearGradient>
    <radialGradient id="amberGlow" cx="62%" cy="38%" r="48%">
      <stop offset="0%" stop-color="#f59e0b" stop-opacity="0.92"/>
      <stop offset="55%" stop-color="#b45309" stop-opacity="0.32"/>
      <stop offset="100%" stop-color="#0f172a" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1000" height="1300" fill="url(#nocturne)"/>
  <rect width="1000" height="1300" fill="url(#amberGlow)"/>
  <rect x="130" y="160" width="290" height="980" fill="#090d16" fill-opacity="0.72"/>
  <rect x="460" y="340" width="410" height="520" fill="#334155" fill-opacity="0.45"/>
  <circle cx="620" cy="495" r="115" fill="#fbbf24" fill-opacity="0.88"/>
  <line x1="130" y1="860" x2="870" y2="860" stroke="#f8fafc" stroke-opacity="0.35" stroke-width="3"/>
</svg>`;
  } else if (variant === 'bronze') {
    svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000" viewBox="0 0 1000 1000">
  <defs>
    <linearGradient id="stoneBg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#ede8df"/>
      <stop offset="100%" stop-color="#d8cfc0"/>
    </linearGradient>
    <linearGradient id="bronzeGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#c49a6c"/>
      <stop offset="50%" stop-color="#7c5a37"/>
      <stop offset="100%" stop-color="#3f2d1c"/>
    </linearGradient>
  </defs>
  <rect width="1000" height="1000" fill="url(#stoneBg)"/>
  <ellipse cx="500" cy="790" rx="220" ry="38" fill="#2c241b" fill-opacity="0.16"/>
  <path d="M500 190 C670 190, 740 360, 620 510 C510 645, 360 600, 360 470 C360 350, 495 310, 565 405 C625 485, 595 700, 480 770 C355 745, 295 570, 330 410 C360 270, 420 190, 500 190 Z" fill="none" stroke="url(#bronzeGrad)" stroke-width="78" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;
  } else {
    svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800">
  <defs>
    <linearGradient id="posterBg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#18181b"/>
      <stop offset="55%" stop-color="#27272a"/>
      <stop offset="100%" stop-color="#451a03"/>
    </linearGradient>
    <linearGradient id="posterAccent" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#f59e0b"/>
      <stop offset="100%" stop-color="#b45309"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="800" fill="url(#posterBg)"/>
  <circle cx="880" cy="360" r="240" fill="url(#posterAccent)" fill-opacity="0.82"/>
  <rect x="140" y="130" width="460" height="540" fill="#faf9f6" fill-opacity="0.08" stroke="#faf9f6" stroke-opacity="0.22" stroke-width="2"/>
  <rect x="640" y="180" width="220" height="440" fill="#18181b" fill-opacity="0.52"/>
  <line x1="140" y1="530" x2="1060" y2="530" stroke="#f5f4f0" stroke-opacity="0.28" stroke-width="2"/>
  <text x="180" y="340" font-family="Georgia, serif" font-size="74" fill="#faf9f6" letter-spacing="2">Licht &amp; Form</text>
  <text x="184" y="405" font-family="system-ui, -apple-system, sans-serif" font-size="24" fill="#d6d3d1" letter-spacing="6">CONTEMPORARY 3D EXHIBITION</text>
</svg>`;
  }

  return Buffer.from(svg, 'utf8');
}

/**
 * Seeds a small, tasteful starter exhibition dataset if the database has no
 * gallerists, galleries, artworks, or exhibitions yet.
 * Safe to invoke on every server boot — never overwrites user data.
 */
export async function seedInitialDataset(db: Database, storage: StorageService): Promise<SeedResult> {
  const [existingEx, existingGal, existingArt, existingGallerist] = await Promise.all([
    db.select({ id: exhibitions.id }).from(exhibitions).limit(1),
    db.select({ id: galleries.id }).from(galleries).limit(1),
    db.select({ id: artworks.id }).from(artworks).limit(1),
    db.select({ id: gallerists.id }).from(gallerists).limit(1),
  ]);

  if (
    existingEx.length > 0 ||
    existingGal.length > 0 ||
    existingArt.length > 0 ||
    existingGallerist.length > 0
  ) {
    return { seeded: false, reason: 'already_initialized' };
  }

  // 1. Store SVG artwork & poster assets
  const horizonBuf = createStarterArtworkSvg('horizon');
  const nightBuf = createStarterArtworkSvg('night');
  const sculptureBuf = createStarterArtworkSvg('bronze');
  const posterBuf = createStarterArtworkSvg('poster');

  const [storedHorizon, storedNight, storedSculpture, storedPoster] = await Promise.all([
    storage.put('horizont-iv.svg', horizonBuf),
    storage.put('nachtstudie.svg', nightBuf),
    storage.put('schleife-in-bronze.svg', sculptureBuf),
    storage.put('licht-und-form-poster.svg', posterBuf),
  ]);

  const [assetHorizon] = await db
    .insert(assets)
    .values({
      kind: 'image',
      storageKey: storedHorizon.storageKey,
      mimeType: 'image/svg+xml',
      sizeBytes: storedHorizon.sizeBytes,
      originalFilename: 'horizont-iv.svg',
      sha256: storedHorizon.sha256,
      variants: {},
    })
    .returning();

  const [assetNight] = await db
    .insert(assets)
    .values({
      kind: 'image',
      storageKey: storedNight.storageKey,
      mimeType: 'image/svg+xml',
      sizeBytes: storedNight.sizeBytes,
      originalFilename: 'nachtstudie.svg',
      sha256: storedNight.sha256,
      variants: {},
    })
    .returning();

  const [assetSculpture] = await db
    .insert(assets)
    .values({
      kind: 'image',
      storageKey: storedSculpture.storageKey,
      mimeType: 'image/svg+xml',
      sizeBytes: storedSculpture.sizeBytes,
      originalFilename: 'schleife-in-bronze.svg',
      sha256: storedSculpture.sha256,
      variants: {},
    })
    .returning();

  const [assetPoster] = await db
    .insert(assets)
    .values({
      kind: 'image',
      storageKey: storedPoster.storageKey,
      mimeType: 'image/svg+xml',
      sizeBytes: storedPoster.sizeBytes,
      originalFilename: 'licht-und-form-poster.svg',
      sha256: storedPoster.sha256,
      variants: {},
    })
    .returning();

  // 2. Procedural default decoration: Museum Bench
  const [benchDec] = await db
    .insert(decorations)
    .values({
      name: 'Museum Bench',
      type: 'procedural',
      proceduralKind: 'museum_bench',
      scale: 1,
      alignX: 0.5,
      alignZ: 0.5,
      rotationYDeg: 0,
    })
    .returning();

  // 3. Procedural Gallery (Enfilade 2 halls, skylight beams, charcoal tiles)
  const [gallery] = await db
    .insert(galleries)
    .values({
      name: 'White Cube Nord',
      slug: 'white-cube-nord',
      description: 'Modern two-hall enfilade gallery with skylight beam ceiling and charcoal museum tiles.',
      modelType: 'procedural',
      proceduralConfig: {
        widthMeters: 12,
        depthMeters: 16,
        heightMeters: 4.6,
        wallMaterial: { albedoColor: '#f5f4f0', roughness: 0.86, metallic: 0, uvScale: 1 },
        floorMaterial: {
          albedoColor: '#6b7075',
          roughness: 0.24,
          metallic: 0.04,
          uvScale: 6,
          uScale: 6,
          vScale: 8,
          rotationDeg: 0,
          refractionIntensity: 0,
          indexOfRefraction: 1.5,
          clearCoatIntensity: 0.35,
          clearCoatRoughness: 0.16,
          floorPreset: 'charcoal_tiles',
        },
        ceilingMaterial: { albedoColor: '#fafafa', roughness: 0.9, metallic: 0, uvScale: 1 },
        lightingPreset: 'warm_museum',
        layoutType: 'enfilade',
        roomCount: 2,
        portalWidthMeters: 4.6,
        portalHeightMeters: 3.4,
        wallThicknessMeters: 0.35,
        ceilingStyle: 'skylight_beams',
        beamSpacingMeters: 2.2,
        skirtingHeightCm: 10,
        skirtingMaterial: { albedoColor: '#3f3f46', roughness: 0.55, metallic: 0.05, uvScale: 1 },
        trackRailsEnabled: true,
        shadowsEnabled: true,
        bloomEnabled: true,
        toneMapping: 'aces',
        decorations: [{ decorationId: benchDec.id, count: 2 }],
      },
      modelMetadata: {
        spawnPosition: { x: 0, y: 1.65, z: 5.5 },
        spawnRotationY: Math.PI,
        wallMeshPrefix: 'wall_',
        floorMeshPrefix: 'floor_',
        colliderMeshPrefix: 'collider_',
      },
    })
    .returning();

  // 4. Artists
  const [elena] = await db
    .insert(artists)
    .values({
      name: 'Elena Voss',
      slug: 'elena-voss',
      shortBio: 'Painter based in Vienna focusing on atmospheric light and architectural geometry.',
      bio: 'Elena Voss works between Vienna and Zurich on large-scale color field and light studies.',
      website: 'https://example.com/elena-voss',
      location: 'Vienna',
    })
    .returning();

  const [lukas] = await db
    .insert(artists)
    .values({
      name: 'Lukas Brandt',
      slug: 'lukas-brandt',
      shortBio: 'Sculptor based in Munich.',
      bio: 'Lukas Brandt combines traditional bronze casting with algorithmic form finding.',
      location: 'Munich',
    })
    .returning();

  // 5. Frames & Pedestal
  const [frameOak] = await db
    .insert(frames)
    .values({
      name: 'Natural Oak 4cm',
      description: 'Shadow-gap natural oak frame with off-white matboard and museum glass.',
      type: 'procedural',
      profileShape: 'shadow_gap',
      profileWidthCm: 4,
      profileDepthCm: 4.5,
      rabbetDepthCm: 0.8,
      matboardWidthCm: 5,
      matboardColor: '#f7f5ef',
      hasGlass: true,
      materialConfig: { albedoColor: '#7a5938', roughness: 0.55, metallic: 0, uvScale: 1 },
    })
    .returning();

  const [frameBlack] = await db
    .insert(frames)
    .values({
      name: 'Shadow Gap Black',
      description: 'Minimalist matte black shadow-gap frame.',
      type: 'procedural',
      profileShape: 'shadow_gap',
      profileWidthCm: 2.5,
      profileDepthCm: 4,
      rabbetDepthCm: 0.8,
      matboardWidthCm: 0,
      matboardColor: '#ffffff',
      hasGlass: false,
      materialConfig: { albedoColor: '#1f1f1f', roughness: 0.35, metallic: 0.1, uvScale: 1 },
    })
    .returning();

  const [pedestalWhite] = await db
    .insert(pedestals)
    .values({
      name: 'Museum Pedestal White 95cm',
      type: 'procedural',
      shape: 'box',
      widthCm: 60,
      depthCm: 60,
      heightCm: 95,
      materialConfig: { albedoColor: '#f2f0ec', roughness: 0.78, metallic: 0, uvScale: 1 },
    })
    .returning();

  // 6. Artworks
  const [artHorizon] = await db
    .insert(artworks)
    .values({
      artistId: elena.id,
      title: 'Horizont IV',
      slug: 'horizont-iv',
      kind: 'painting',
      description: 'Layered oil study in warm ochre and indigo tones on raw Belgian linen.',
      year: '2026',
      medium: 'Oil on Canvas',
      edition: 'Unique',
      editionSize: 1,
      tags: ['Abstract', 'Oil'],
      widthCm: 140,
      heightCm: 100,
      depthCm: 3.5,
      primaryAssetId: assetHorizon.id,
      defaultFrameId: frameOak.id,
      saleStatus: 'for_sale',
      priceCents: 380000,
      currency: 'EUR',
      showPrice: true,
      externalBuyUrl: 'https://example.com/shop/horizont-iv',
      inquiryEnabled: true,
      likesCount: 24,
    })
    .returning();

  const [artNight] = await db
    .insert(artworks)
    .values({
      artistId: elena.id,
      title: 'Nachtstudie',
      slug: 'nachtstudie',
      kind: 'painting',
      description: 'Minimalist composition exploring contrasts in urban night light.',
      year: '2025',
      medium: 'Acrylic & Pigment on Wood',
      edition: 'Unique',
      editionSize: 1,
      tags: ['Minimal', 'Night'],
      widthCm: 100,
      heightCm: 130,
      depthCm: 3,
      primaryAssetId: assetNight.id,
      defaultFrameId: frameBlack.id,
      saleStatus: 'sold',
      priceCents: 290000,
      currency: 'EUR',
      showPrice: false,
      inquiryEnabled: true,
      likesCount: 41,
    })
    .returning();

  const [artBronze] = await db
    .insert(artworks)
    .values({
      artistId: lukas.id,
      title: 'Schleife in Bronze',
      slug: 'schleife-in-bronze',
      kind: 'sculpture',
      description: 'Cast bronze with hand-polished edges and warm patina.',
      year: '2026',
      medium: 'Bronze, patinated',
      edition: 'Edition 2/5',
      editionSize: 5,
      tags: ['Sculpture', 'Bronze'],
      widthCm: 55,
      heightCm: 75,
      depthCm: 55,
      primaryAssetId: assetSculpture.id,
      defaultPedestalId: pedestalWhite.id,
      saleStatus: 'for_sale',
      priceCents: 640000,
      currency: 'EUR',
      showPrice: true,
      inquiryEnabled: true,
      likesCount: 19,
    })
    .returning();

  // 7. Exhibition
  const [exhibition] = await db
    .insert(exhibitions)
    .values({
      galleryId: gallery.id,
      posterAssetId: assetPoster.id,
      slug: 'licht-und-form-2026',
      title: 'Licht & Form 2026',
      subtitle: 'Contemporary painting and sculpture in virtual space',
      description:
        'A curated starter exhibition featuring framed paintings, architectural lighting, and patinated bronze sculpture. Edit or replace it anytime in the Backoffice.',
      status: 'published',
      startsAt: new Date('2026-05-01T10:00:00.000Z'),
      endsAt: new Date('2026-12-31T20:00:00.000Z'),
      visibility: 'public',
      isFeatured: true,
      themeConfig: {
        primaryColor: '#111111',
        accentColor: '#b45309',
        backgroundColor: '#faf9f6',
        surfaceColor: '#ffffff',
        textColor: '#18181b',
        buttonColor: '#e4e4e7',
        buttonTextColor: '#18181b',
        fontFamilyHeading: 'Georgia, serif',
        fontFamilyBody: 'system-ui, -apple-system, sans-serif',
        fontStylesheetUrl: null,
        borderRadiusPx: 10,
        logoAssetId: null,
        customCss: '',
      },
      sceneConfig: {
        spawnPositionOverride: { x: 0, y: 1.65, z: 5.5 },
        spawnRotationYOverride: Math.PI,
        ambientAudioAssetId: null,
        ambientAudioPlaylist: [],
        ambientAudioVolume: 0.35,
        guidedTourEnabled: true,
        autostartTour: false,
        guidedTourSpeed: 1.2,
        guidedTourDwellSeconds: 5,
        tourOrderMode: 'room_clockwise',
      },
    })
    .returning();

  // 8. Exhibition Placements (Room 0 West wall, East wall, and center-north floor)
  await db.insert(exhibitionPlacements).values([
    {
      exhibitionId: exhibition.id,
      artworkId: artHorizon.id,
      placementType: 'wall',
      position: { x: -5.98, y: 1.85, z: -1.5 },
      rotation: { x: 0, y: Math.PI / 2, z: 0 },
      scaleOverride: 1,
      surfaceMeshName: 'wall_r0_west',
      spotlightConfig: { enabled: true, intensity: 1.4, colorHex: '#fff6e5', angleDeg: 45 },
      tourOrder: 1,
      curatorialNote: 'Opening work of the exhibition.',
    },
    {
      exhibitionId: exhibition.id,
      artworkId: artNight.id,
      placementType: 'wall',
      position: { x: 5.98, y: 1.85, z: -1.5 },
      rotation: { x: 0, y: -Math.PI / 2, z: 0 },
      scaleOverride: 1,
      surfaceMeshName: 'wall_r0_east',
      spotlightConfig: { enabled: true, intensity: 1.4, colorHex: '#fff6e5', angleDeg: 45 },
      tourOrder: 2,
    },
    {
      exhibitionId: exhibition.id,
      artworkId: artBronze.id,
      placementType: 'pedestal',
      position: { x: 0, y: 0, z: -4.2 },
      rotation: { x: 0, y: 0.4, z: 0 },
      scaleOverride: 1,
      surfaceMeshName: 'floor_room_0',
      spotlightConfig: { enabled: true, intensity: 1.6, colorHex: '#fffaf0', angleDeg: 50 },
      tourOrder: 3,
      curatorialNote: 'Freestanding bronze sculpture along the central sightline.',
    },
  ]);

  // 9. Default Gallerist Profile
  await db.insert(gallerists).values({
    title: 'Galerie Licht & Form',
    subtitle: 'Contemporary Fine Art · Vienna & Zurich',
    ownerName: 'Dr. Clara Lindemann',
    introHtml:
      '<p>Welcome to our virtual exhibition spaces. Explore curated solo and group shows in 3D, inspect works up close, and contact us directly for acquisition inquiries.</p>',
    contactEmail: 'gallery@example.com',
    contactPhone: '+43 1 555 0199',
    address: 'Museumsquartier 12, 1070 Vienna, Austria',
    openingHours: 'Tue–Sat 11:00–18:00 (Virtual Gallery 24/7)',
    website: 'https://example.com',
    imprintHtml:
      '<p><strong>Galerie Licht &amp; Form</strong> · Museumsquartier 12, 1070 Vienna · VAT ID ATU00000000</p>',
    isActive: true,
    themeConfig: {
      primaryColor: '#111111',
      accentColor: '#b45309',
      backgroundColor: '#faf9f6',
      surfaceColor: '#ffffff',
      textColor: '#18181b',
      buttonColor: '#e4e4e7',
      buttonTextColor: '#18181b',
      fontFamilyHeading: 'Georgia, serif',
      fontFamilyBody: 'system-ui, -apple-system, sans-serif',
      fontStylesheetUrl: null,
      borderRadiusPx: 10,
      logoAssetId: null,
      customCss: '',
    },
  });

  return { seeded: true, exhibitionSlug: exhibition.slug };
}
