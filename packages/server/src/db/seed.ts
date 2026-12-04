import { eq } from 'drizzle-orm';
import { loadConfig } from '../config.js';
import { createDb } from './index.js';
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
import { createStorageService } from '../storage.js';

function createPaintingSvg(title: string, c1: string, c2: string, c3: string): Buffer {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900" viewBox="0 0 1200 900">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${c1}"/>
      <stop offset="55%" stop-color="${c2}"/>
      <stop offset="100%" stop-color="${c3}"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="900" fill="url(#bg)"/>
  <circle cx="420" cy="400" r="240" fill="rgba(255,255,255,0.18)"/>
  <rect x="560" y="210" width="380" height="480" fill="rgba(17,17,17,0.22)"/>
  <rect x="90" y="90" width="1020" height="720" fill="none" stroke="rgba(255,255,255,0.45)" stroke-width="10"/>
  <text x="140" y="760" font-family="Georgia, serif" font-size="44" font-weight="bold" fill="rgba(255,255,255,0.88)">${title}</text>
</svg>`;
  return Buffer.from(svg, 'utf8');
}

async function main() {
  const config = loadConfig();
  const { db, pool } = createDb(config.DATABASE_URL);
  const storage = createStorageService(config);

  try {
    // Check if exhibition already exists
    const [existingEx] = await db
      .select()
      .from(exhibitions)
      .where(eq(exhibitions.slug, 'licht-und-form-2026'))
      .limit(1);

    if (existingEx) {
      console.log('Exhibition "licht-und-form-2026" already exists in database — skipping seed.');
      return;
    }

    // 1. Store SVG artwork assets
    const horizonBuf = createPaintingSvg('Horizont IV', '#1e3a5f', '#c86d51', '#f2d0a4');
    const nightBuf = createPaintingSvg('Nachtstudie', '#111827', '#334155', '#d97706');
    const sculpturePlaceholderBuf = createPaintingSvg('Schleife in Bronze', '#3f362c', '#9a7b4f', '#d6c3a5');

    const [storedHorizon, storedNight, storedSculpture] = await Promise.all([
      storage.put('horizont-iv.svg', horizonBuf),
      storage.put('nachtstudie.svg', nightBuf),
      storage.put('schleife-in-bronze.svg', sculpturePlaceholderBuf),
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
          skirtingColor: '#3f3f46',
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
        slug: 'licht-und-form-2026',
        title: 'Licht & Form 2026',
        subtitle: 'Contemporary painting and sculpture in virtual space',
        description:
          'A curated exhibition featuring framed paintings, architectural lighting, and patinated bronze sculpture.',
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

    // 8. Exhibition Placements (on Room 0 West wall, East wall, and center-north floor)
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

    console.log('Seeded exhibition "licht-und-form-2026" successfully.');

    const existingGallerists = await db.select().from(gallerists).limit(1);
    if (existingGallerists.length === 0) {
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
      console.log('Seeded default gallerist profile.');
    }
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
