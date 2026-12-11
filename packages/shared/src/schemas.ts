import { z } from 'zod';

// --- Primitives & Helpers ---

export const uuidSchema = z.string().uuid();
export const slugSchema = z
  .string()
  .min(1)
  .max(120)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must be lowercase alphanumeric with hyphens');

export const hexColorSchema = z
  .string()
  .regex(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/, 'Must be a valid hex color');

export const vector3Schema = z.object({
  x: z.number(),
  y: z.number(),
  z: z.number(),
});

export const floorPresetSchema = z.string().trim().min(1).max(200);

export const wallPresetSchema = z.string().trim().min(1).max(200);

export const materialTexturePresetRefSchema = z
  .string()
  .regex(/^preset:[a-zA-Z0-9][a-zA-Z0-9._-]*$/, 'Must be a valid material texture preset reference')
  .max(207)
  .refine((val) => !val.includes('..'), 'Invalid material texture preset reference');

export const textureAssetRefSchema = z.union([uuidSchema, materialTexturePresetRefSchema]);

export const materialConfigSchema = z.object({
  albedoColor: hexColorSchema.default('#ffffff'),
  emissiveColor: hexColorSchema.nullable().optional(),
  emissiveIntensity: z.number().min(0).max(5).optional(),
  ambientColor: hexColorSchema.nullable().optional(),
  reflectivityColor: hexColorSchema.nullable().optional(),
  clearCoatTintColor: hexColorSchema.nullable().optional(),
  roughness: z.number().min(0).max(1).default(0.6),
  metallic: z.number().min(0).max(1).default(0),
  glossiness: z.number().min(0).max(1).nullable().optional(),
  directIntensity: z.number().min(0).max(2).optional(),
  alpha: z.number().min(0).max(1).optional(),
  albedoTextureAssetId: textureAssetRefSchema.nullable().optional(),
  bumpTextureAssetId: textureAssetRefSchema.nullable().optional(),
  bumpLevel: z.number().min(0).max(4).optional(),
  normalTextureAssetId: textureAssetRefSchema.nullable().optional(),
  roughnessTextureAssetId: uuidSchema.nullable().optional(),
  ambientTextureAssetId: uuidSchema.nullable().optional(),
  emissiveTextureAssetId: uuidSchema.nullable().optional(),
  uvScale: z.number().positive().default(1),
  uScale: z.number().positive().optional(),
  vScale: z.number().positive().optional(),
  rotationDeg: z.number().min(0).max(360).optional(),
  uOffset: z.number().optional(),
  vOffset: z.number().optional(),
  refractionIntensity: z.number().min(0).max(1).optional(),
  indexOfRefraction: z.number().min(1).max(2.5).optional(),
  clearCoatIntensity: z.number().min(0).max(1).optional(),
  clearCoatRoughness: z.number().min(0).max(1).optional(),
  clearCoatIndexOfRefraction: z.number().min(1).max(2.5).optional(),
  environmentIntensity: z.number().min(0).max(2).optional(),
  floorPreset: floorPresetSchema.optional(),
  wallPreset: wallPresetSchema.optional(),
});

// --- Assets ---

export const assetKindSchema = z.enum(['image', 'model_gltf', 'texture', 'font', 'audio', 'video']);
export const updateTextureSchema = z.object({
  name: z.string().trim().min(1).max(160),
});

export const assetVariantsSchema = z.object({
  thumb: z.string().optional(),
  web: z.string().optional(),
  texture2k: z.string().optional(),
});

// --- Gallery ---

export const galleryModelTypeSchema = z.enum(['procedural', 'gltf']);

export const decorationTypeSchema = z.enum(['gltf', 'procedural', 'decal', 'video', 'text_mesh']);

export const decorationHotspotConfigSchema = z.object({
  enabled: z.boolean().default(false),
  title: z.string().trim().max(200).default(''),
  bodyHtml: z.string().max(20000).default(''),
  /** @deprecated Legacy markdown fallback; prefer bodyHtml */
  bodyMarkdown: z.string().max(10000).optional(),
  linkUrl: z.string().url().nullable().or(z.literal('')).optional(),
  linkLabel: z.string().trim().max(120).nullable().optional(),
  mediaAssetId: uuidSchema.nullable().optional(),
  highlightColor: hexColorSchema.nullable().optional(),
  /** @deprecated Replaced by highlightColor */
  showIndicator: z.boolean().optional(),
});
export const proceduralDecorationKindSchema = z.enum([
  'museum_bench',
  'round_bench',
  'wooden_bench',
  'l_bench',
  'lounge_chair',
  'plant_pot',
  'planter_box',
  'olive_tree',
  'fiddle_leaf_fig',
  'monstera_plant',
  'snake_plant',
  'bamboo_planter',
  'dried_branch_vase',
  'info_kiosk',
  'sculpture_platform',
  'sculpture_pedestal',
  'display_vitrine',
  'reception_desk',
  'floor_lamp',
  'stanchion_barrier',
  'catalog_table',
  'easel_display',
  'wall_divider',
]);

export const createDecorationSchema = z.object({
  name: z.string().min(1).max(160),
  type: decorationTypeSchema.default('gltf'),
  proceduralKind: proceduralDecorationKindSchema.nullable().optional(),
  modelAssetId: uuidSchema.nullable().optional(),
  textureAssetId: uuidSchema.nullable().optional(),
  videoAssetId: uuidSchema.nullable().optional(),
  videoLoop: z.boolean().default(true),
  videoMuted: z.boolean().default(true),
  videoAutoplay: z.boolean().default(true),
  decalWidthMeters: z.number().positive().max(30).default(1.2),
  decalHeightMeters: z.number().positive().max(30).default(1.2),
  decalOpacity: z.number().min(0.05).max(1).default(1),
  decalTintColor: hexColorSchema.default('#ffffff'),
  textContent: z.string().max(1000).nullable().optional(),
  textFont: z.string().max(160).nullable().optional(),
  textSize: z.number().min(0.05).max(10).default(0.45),
  textDepth: z.number().min(0.005).max(2).default(0.06),
  textResolution: z.number().int().min(1).max(32).default(8),
  materialConfig: materialConfigSchema.nullable().optional(),
  hotspotConfig: decorationHotspotConfigSchema.nullable().optional(),
  collidable: z.boolean().default(true),
  scale: z.number().positive().max(50).default(1),
  /** Horizontal room alignment: 0 = left, 0.5 = center, 1 = right */
  alignX: z.number().min(0).max(1).default(0.5),
  /** Vertical/depth room alignment: 0 = top (north), 0.5 = center, 1 = bottom (south) */
  alignZ: z.number().min(0).max(1).default(0.5),
  rotationYDeg: z.number().min(0).max(360).default(0),
});

export const galleryDecorationRuleSchema = z.object({
  decorationId: uuidSchema,
  count: z.number().int().min(1).max(50).default(1),
});

export const createDecorationPlacementSchema = z.object({
  exhibitionId: uuidSchema,
  decorationId: uuidSchema,
  position: vector3Schema,
  rotation: vector3Schema.default({ x: 0, y: 0, z: 0 }),
  surfaceNormal: vector3Schema.nullable().optional(),
  scaleOverride: z.number().positive().max(50).default(1),
  hotspotOverride: decorationHotspotConfigSchema.nullable().optional(),
});

export const updateDecorationPlacementSchema = createDecorationPlacementSchema.partial();

export const createGalleryDecorationPlacementSchema = z.object({
  galleryId: uuidSchema,
  decorationId: uuidSchema,
  position: vector3Schema,
  rotation: vector3Schema.default({ x: 0, y: 0, z: 0 }),
  surfaceNormal: vector3Schema.nullable().optional(),
  scaleOverride: z.number().positive().max(50).default(1),
  hotspotOverride: decorationHotspotConfigSchema.nullable().optional(),
});

export const updateGalleryDecorationPlacementSchema = createGalleryDecorationPlacementSchema.partial();

export const galleryLayoutTypeSchema = z.enum([
  'single_hall',
  'enfilade',
  'corridor_wings',
  'courtyard_loop',
  'angled_loop',
]);

export const ceilingStyleSchema = z.enum([
  'flat_recessed',
  'skylight_beams',
  'coffered',
  'luminous_grid',
  'pitched_truss_skylight',
  'pitched_truss_closed',
  'pitched_panel_skylights',
  'wood_slat_perimeter_skylight',
  'exposed_joists',
  'baffle_skylight',
  'ribbed_led_canopy',
  'oculus_sky',
  'coffered_sky_grid',
  'coffered_accent_grid',
]);
export const columnStyleSchema = z.enum(['none', 'square_concrete', 'round_concrete', 'cast_iron']);
export const skirtingStyleSchema = z.enum(['flush', 'shadow_gap', 'vent_grille', 'recessed_plinth']);
export const portalFrameStyleSchema = z.enum([
  'frameless',
  'wood_trim',
  'slim_casing',
  'stepped_architrave',
  'classical_cornice',
  'shadow_gap_reveal',
  'deep_portal_liner',
  'altbau_ogee_miter',
  'soft_curved_cove',
  'fluted_pilaster_crown',
]);
export const windowStyleSchema = z.enum([
  'none',
  'industrial_end_window',
  'corner_slit',
  'low_ribbon',
  'panoramic_landscape',
  'arched_salon',
  'skyline_terrace',
  'classic_mullioned_bays',
  'circular_pivot',
  'bench_panoramic',
  'oriental_pointed_arch',
]);
export const windowGlazingSchema = z.enum([
  'auto',
  'clear_skybox',
  'frosted_emissive',
  'motif_daylight',
  'motif_landscape',
  'motif_skyline',
]);
export const skyboxPresetSchema = z.string().trim().min(1).max(200);
export const skyboxAssetKindSchema = z.enum(['image', 'gltf']);
export const trackStyleSchema = z.enum(['wall_wash', 'perimeter_loop', 'recessed_slot', 'suspended_cable']);
export const shadowQualitySchema = z.enum(['low', 'medium', 'high', 'ultra']);

export const proceduralGalleryConfigSchema = z.object({
  widthMeters: z.number().min(3).max(100).default(12),
  depthMeters: z.number().min(3).max(100).default(16),
  heightMeters: z.number().min(2.4).max(20).default(4.4),
  wallMaterial: materialConfigSchema.default({ albedoColor: '#f5f4f0', roughness: 0.85, metallic: 0, uvScale: 1 }),
  floorMaterial: materialConfigSchema.default({
    albedoColor: '#6b7075',
    roughness: 0.28,
    metallic: 0.05,
    uvScale: 4,
    uScale: 6,
    vScale: 8,
    rotationDeg: 0,
    refractionIntensity: 0,
    indexOfRefraction: 1.5,
    clearCoatIntensity: 0.35,
    clearCoatRoughness: 0.18,
    floorPreset: 'charcoal_tiles',
  }),
  ceilingMaterial: materialConfigSchema.default({ albedoColor: '#fafafa', roughness: 0.9, metallic: 0, uvScale: 1 }),
  accentWallMaterial: materialConfigSchema.nullable().optional(),
  skirtingMaterial: materialConfigSchema.nullable().optional(),
  partitionEdgeMaterial: materialConfigSchema.nullable().optional(),
  ceilingStructureMaterial: materialConfigSchema.nullable().optional(),
  ceilingAccentMaterial: materialConfigSchema.nullable().optional(),
  ceilingGlassMaterial: materialConfigSchema.nullable().optional(),
  portalFrameMaterial: materialConfigSchema.nullable().optional(),
  columnMaterial: materialConfigSchema.nullable().optional(),
  lightingPreset: z
    .enum(['daylight', 'warm_museum', 'dramatic_spot', 'bright_white_cube'])
    .default('warm_museum'),

  // V2 Layout & Multi-Room Architecture
  layoutType: galleryLayoutTypeSchema.optional(),
  seed: z.number().int().optional(),
  roomCount: z.number().int().min(1).max(24).optional(),
  corridorsBetweenRooms: z.boolean().optional(),
  corridorWidthMeters: z.number().min(2.0).max(8).optional(),
  corridorLengthMeters: z.number().min(2.0).max(16).optional(),
  portalWidthMeters: z.number().min(2.0).max(8).optional(),
  portalHeightMeters: z.number().min(2.4).max(6).optional(),
  wallThicknessMeters: z.number().min(0.15).max(0.8).optional(),
  partitionWalls: z.boolean().optional(),

  // V2 Architectural Details
  ceilingStyle: ceilingStyleSchema.optional(),
  beamSpacingMeters: z.number().min(1.2).max(4.5).optional(),
  skirtingHeightCm: z.number().min(0).max(25).optional(),
  skirtingColor: hexColorSchema.optional(),
  skirtingStyle: skirtingStyleSchema.optional(),
  trackRailsEnabled: z.boolean().optional(),
  trackStyle: trackStyleSchema.optional(),
  columnStyle: columnStyleSchema.optional(),
  portalFrameStyle: portalFrameStyleSchema.optional(),
  windowStyle: windowStyleSchema.optional(),
  windowGlazing: windowGlazingSchema.optional(),
  skyboxPreset: skyboxPresetSchema.optional(),
  skyboxAssetId: uuidSchema.nullable().optional(),
  skyboxAssetKind: skyboxAssetKindSchema.nullable().optional(),
  skyboxRotationDeg: z.number().min(0).max(360).optional(),
  accentWallColor: hexColorSchema.nullable().optional(),
  partitionEdgeColor: hexColorSchema.nullable().optional(),
  upperCoveHeightMeters: z.number().min(0).max(3).optional(),
  woodenSideDecks: z.boolean().optional(),

  // V2 Lighting, Shadows & Post-Processing
  ambientIntensity: z.number().min(0.05).max(1.5).optional(),
  environmentIntensity: z.number().min(0.1).max(2.0).optional(),
  keyLightIntensity: z.number().min(0).max(4).optional(),
  skylightSunElevationDeg: z.number().min(15).max(85).optional(),
  skylightSunAzimuthDeg: z.number().min(0).max(360).optional(),
  spotColorTempKelvin: z.number().min(2400).max(7000).optional(),
  spotIntensity: z.number().min(0).max(4).optional(),
  spotAngleDeg: z.number().min(20).max(90).optional(),
  spotSpacingMeters: z.number().min(1.2).max(5).optional(),
  shadowsEnabled: z.boolean().optional(),
  shadowQuality: shadowQualitySchema.optional(),
  shadowDarkness: z.number().min(0).max(0.95).optional(),
  ssaoEnabled: z.boolean().optional(),
  ssaoStrength: z.number().min(0.2).max(2.5).optional(),
  exposure: z.number().min(0.4).max(2.0).optional(),
  contrast: z.number().min(0.5).max(2.0).optional(),
  bloomEnabled: z.boolean().optional(),
  toneMapping: z.enum(['aces', 'standard']).optional(),

  // V2 Procedural Decoration Distribution Rules
  decorations: z.array(galleryDecorationRuleSchema).optional(),
});

export const galleryModelMetadataSchema = z.object({
  spawnPosition: vector3Schema.default({ x: 0, y: 1.65, z: 5 }),
  spawnRotationY: z.number().default(Math.PI),
  wallMeshPrefix: z.string().default('wall_'),
  floorMeshPrefix: z.string().default('floor_'),
  colliderMeshPrefix: z.string().default('collider_'),
  environmentAssetId: uuidSchema.nullable().optional(),
});

export const createGallerySchema = z.object({
  name: z.string().min(1).max(160),
  slug: slugSchema,
  description: z.string().max(4000).default(''),
  modelType: galleryModelTypeSchema.default('procedural'),
  proceduralConfig: proceduralGalleryConfigSchema.optional(),
  modelAssetId: uuidSchema.nullable().optional(),
  modelMetadata: galleryModelMetadataSchema.default({
    spawnPosition: { x: 0, y: 1.65, z: 5 },
    spawnRotationY: Math.PI,
    wallMeshPrefix: 'wall_',
    floorMeshPrefix: 'floor_',
    colliderMeshPrefix: 'collider_',
  }),
  previewAssetId: uuidSchema.nullable().optional(),
});

// --- Artist ---

export const socialLinksSchema = z.object({
  instagram: z.string().url().optional(),
  x: z.string().url().optional(),
  portfolio: z.string().url().optional(),
});

export const artistLinkSchema = z.object({
  label: z.string().min(1).max(120),
  url: z.string().url(),
});

export const commissionBaseSchema = z.enum(['gross', 'net_after_tax', 'net_after_fees']);

export const createArtistSchema = z.object({
  name: z.string().min(1).max(160),
  slug: slugSchema,
  shortBio: z.string().max(5000).default(''),
  bio: z.string().max(50000).default(''),
  avatarAssetId: uuidSchema.nullable().optional(),
  website: z.string().url().nullable().optional(),
  email: z.string().email().nullable().optional(),
  socialLinks: socialLinksSchema.default({}),
  externalLinks: z.array(artistLinkSchema).max(20).default([]),
  location: z.string().max(160).nullable().optional(),
  birthYear: z.number().int().min(1400).max(2100).nullable().optional(),
  defaultCommissionBps: z.number().int().min(0).max(10000).nullable().optional(),
  commissionBase: commissionBaseSchema.nullable().optional(),
  agreementNote: z.string().max(4000).default(''),
  agreementAssetId: uuidSchema.nullable().optional(),
  externalId: z.string().max(200).nullable().optional(),
  externalSource: z.string().max(100).nullable().optional(),
});

// --- Frame (3D Frames for 2D Artworks) ---

export const frameTypeSchema = z.enum(['procedural', 'gltf']);
export const frameProfileShapeSchema = z.enum(['flat', 'beveled', 'shadow_gap', 'ornate']);

export const createFrameSchema = z.object({
  name: z.string().min(1).max(160),
  description: z.string().max(1000).default(''),
  type: frameTypeSchema.default('procedural'),
  profileShape: frameProfileShapeSchema.default('beveled'),
  profileWidthCm: z.number().min(0.2).max(30).default(3),
  profileDepthCm: z.number().min(0.5).max(20).default(3.5),
  rabbetDepthCm: z.number().min(0).max(10).default(0.8),
  paddingCm: z.number().min(0).max(20).default(0),
  matboardWidthCm: z.number().min(0).max(30).default(0),
  matboardColor: hexColorSchema.default('#f7f5ef'),
  hasGlass: z.boolean().default(false),
  materialConfig: materialConfigSchema.default({ albedoColor: '#2a2420', roughness: 0.45, metallic: 0.05, uvScale: 1 }),
  modelAssetId: uuidSchema.nullable().optional(),
  previewAssetId: uuidSchema.nullable().optional(),
});

// --- Pedestal (3D Plinths for Sculptures) ---

export const pedestalTypeSchema = z.enum(['procedural', 'gltf']);
export const pedestalShapeSchema = z.enum(['box', 'cylinder']);

export const createPedestalSchema = z.object({
  name: z.string().min(1).max(160),
  type: pedestalTypeSchema.default('procedural'),
  shape: pedestalShapeSchema.default('box'),
  widthCm: z.number().min(10).max(300).default(50),
  depthCm: z.number().min(10).max(300).default(50),
  heightCm: z.number().min(10).max(200).default(100),
  materialConfig: materialConfigSchema.default({ albedoColor: '#f2f0ec', roughness: 0.75, metallic: 0, uvScale: 1 }),
  modelAssetId: uuidSchema.nullable().optional(),
});

// --- Artwork ---

export const artworkKindSchema = z.enum(['painting', 'sculpture', 'video']);
export const saleStatusSchema = z.enum(['for_sale', 'not_for_sale', 'reserved', 'sold']);

export const createArtworkSchema = z.object({
  artistId: uuidSchema,
  title: z.string().min(1).max(240),
  slug: slugSchema,
  workNumber: z.string().max(80).nullable().optional(),
  kind: artworkKindSchema.default('painting'),
  description: z.string().max(20000).default(''),
  year: z.string().max(40).nullable().optional(),
  medium: z.string().max(200).nullable().optional(),
  edition: z.string().max(120).nullable().optional(),
  editionSize: z.number().int().min(1).max(100000).default(1),
  editionSoldCount: z.number().int().min(0).max(100000).default(0),
  tags: z.array(z.string().max(60)).max(20).default([]),
  widthCm: z.number().positive().max(2000),
  heightCm: z.number().positive().max(2000),
  depthCm: z.number().positive().max(2000).default(3),
  cornerRadiusMm: z.number().min(0).max(200).default(3),
  canvasColor: hexColorSchema.default('#e6e2d8'),
  weightKg: z.number().positive().max(10000).nullable().optional(),
  primaryAssetId: uuidSchema,
  galleryAssetIds: z.array(uuidSchema).default([]),
  audioGuideAssetId: uuidSchema.nullable().optional(),
  defaultFrameId: uuidSchema.nullable().optional(),
  defaultPedestalId: uuidSchema.nullable().optional(),
  saleStatus: saleStatusSchema.default('not_for_sale'),
  priceCents: z.number().int().nonnegative().nullable().optional(),
  currency: z.string().length(3).default('EUR'),
  showPrice: z.boolean().default(true),
  externalBuyUrl: z.string().url().nullable().optional(),
  inquiryEnabled: z.boolean().default(true),
  shippingCostCents: z.number().int().nonnegative().nullable().optional(),
  directBuyEnabled: z.boolean().default(false),
  externalId: z.string().max(200).nullable().optional(),
  externalSource: z.string().max(100).nullable().optional(),
});

// --- Exhibition ---

export const exhibitionStatusSchema = z.enum(['draft', 'scheduled', 'published', 'archived']);
export const exhibitionVisibilitySchema = z.enum(['public', 'unlisted', 'password']);
export const exhibitionCommerceModeSchema = z.enum(['showcase', 'inquiry', 'external', 'direct_stripe', 'mixed']);

export const purchaseTermsConfigSchema = z.object({
  termsDe: z.string().max(10000).default(''),
  termsEn: z.string().max(10000).default(''),
  shippingNoteDe: z.string().max(2000).default(''),
  shippingNoteEn: z.string().max(2000).default(''),
  pickupInfoDe: z.string().max(2000).default(''),
  pickupInfoEn: z.string().max(2000).default(''),
});

export const commerceSettingsSchema = z.object({
  defaultCurrency: z.string().trim().length(3).default('EUR'),
  defaultTaxRateBps: z.coerce.number().int().min(0).max(10000).default(700),
  defaultCommissionBps: z.coerce.number().int().min(0).max(10000).default(3000),
  defaultCommissionBase: commissionBaseSchema.default('net_after_tax'),
  termsUrl: z.string().url().nullable().or(z.literal('')).optional(),
  withdrawalPolicyUrl: z.string().url().nullable().or(z.literal('')).optional(),
  defaultPurchaseTerms: purchaseTermsConfigSchema.default({}),
  outboundWebhookUrls: z.array(z.string().url()).max(20).default([]),
  webhookSecret: z.string().max(200).optional().default(''),
  utmSource: z.string().trim().max(80).default('art-gallery'),
  utmMedium: z.string().trim().max(80).default('3d-exhibition'),
  stripeEnabled: z.boolean().default(false),
  stripeSecretKey: z.string().max(300).optional().default(''),
  stripeWebhookSecret: z.string().max(300).optional().default(''),
  defaultShippingCents: z.coerce.number().int().nonnegative().default(0),
  reservationMinutes: z.coerce.number().int().min(5).max(120).default(20),
});

export const createStripeCheckoutSchema = z.object({
  exhibitionId: uuidSchema,
  artworkId: uuidSchema,
  quantity: z.coerce.number().int().min(1).max(100).default(1),
  buyerEmail: z.string().trim().email().optional().or(z.literal('')),
  acceptedTerms: z.literal(true),
  acceptedWithdrawal: z.literal(true),
  locale: z.enum(['en', 'de']).default('en'),
});

// --- Privacy-First Analytics & Webhooks ---

export const analyticsEventTypeSchema = z.enum([
  'exhibition_view',
  'artwork_inspect',
  'artwork_like',
  'inquiry_start',
  'inquiry_submit',
  'external_buy_click',
  'checkout_start',
  'checkout_complete',
]);

export const trackAnalyticsEventSchema = z.object({
  eventType: analyticsEventTypeSchema,
  exhibitionId: uuidSchema.nullable().optional(),
  artworkId: uuidSchema.nullable().optional(),
  durationSec: z.number().int().min(0).max(86400).nullable().optional(),
  referrerDomain: z.string().max(200).nullable().optional(),
});

export const webhookEventTypeSchema = z.enum(['inquiry.created', 'sale.created', 'sale.updated']);

export const inboundExternalSaleSchema = z
  .object({
    externalOrderId: z.string().trim().min(1).max(200),
    artworkId: uuidSchema.optional(),
    artworkSlug: z.string().trim().min(1).max(160).optional(),
    artworkExternalId: z.string().trim().min(1).max(200).optional(),
    exhibitionId: uuidSchema.nullable().optional(),
    quantity: z.coerce.number().int().min(1).max(10000).default(1),
    currency: z.string().trim().length(3).default('EUR'),
    grossAmountCents: z.coerce.number().int().nonnegative(),
    shippingCents: z.coerce.number().int().nonnegative().default(0),
    taxRateBps: z.coerce.number().int().min(0).max(10000).optional(),
    paymentFeeCents: z.coerce.number().int().nonnegative().default(0),
    buyerName: z.string().trim().min(1).max(200),
    buyerEmail: z.string().trim().email().nullable().or(z.literal('')).optional(),
    buyerCountry: z.string().trim().max(80).nullable().optional(),
    paymentStatus: z.enum(['pending', 'paid', 'refunded', 'cancelled']).default('paid'),
    markArtworkSold: z.boolean().default(true),
    soldAt: z.string().datetime().optional(),
    notes: z.string().max(4000).default(''),
  })
  .refine(
    (data) => Boolean(data.artworkId || data.artworkSlug || data.artworkExternalId),
    'One of artworkId, artworkSlug, or artworkExternalId is required',
  );

export const exhibitionThemeConfigSchema = z.object({
  primaryColor: hexColorSchema.default('#111111'),
  accentColor: hexColorSchema.default('#b45309'),
  backgroundColor: hexColorSchema.default('#faf9f6'),
  surfaceColor: hexColorSchema.default('#ffffff'),
  textColor: hexColorSchema.default('#18181b'),
  buttonColor: hexColorSchema.default('#e4e4e7'),
  buttonTextColor: hexColorSchema.default('#18181b'),
  fontFamilyHeading: z.string().max(200).default('Georgia, serif'),
  fontFamilyBody: z.string().max(200).default('system-ui, -apple-system, sans-serif'),
  fontStylesheetUrl: z.string().url().nullable().optional(),
  borderRadiusPx: z.number().int().min(0).max(32).default(8),
  logoAssetId: uuidSchema.nullable().optional(),
  customCss: z.string().max(20000).default(''),
});

export const ambientAudioTrackSchema = z.object({
  assetId: uuidSchema,
  title: z.string().trim().min(1).max(200),
});

export const tourOrderModeSchema = z.enum([
  'room_clockwise',
  'room_counterclockwise',
  'nearest_neighbor',
  'manual',
]);

export const multiplayerAvatarStyleSchema = z.enum([
  'minimal',
  'visor',
  'stylized',
  'wooden_mannequin',
]);

export const artworkTitleTextAlignSchema = z.enum(['left', 'center', 'right']);

export const artworkTitleTextConfigSchema = z.object({
  enabled: z.boolean().default(false),
  color: hexColorSchema.default('#222226'),
  font: z.string().max(160).default('droid_sans_regular'),
  sizeCm: z.number().min(1).max(100).default(6),
  depthCm: z.number().min(0.1).max(20).default(1),
  resolution: z.number().int().min(1).max(32).default(8),
  horizontalAlign: artworkTitleTextAlignSchema.default('left'),
});

export const exhibitionSceneConfigSchema = z.object({
  spawnPositionOverride: vector3Schema.nullable().optional(),
  spawnRotationYOverride: z.number().nullable().optional(),
  ambientAudioAssetId: uuidSchema.nullable().optional(),
  ambientAudioPlaylist: z.array(ambientAudioTrackSchema).max(50).default([]),
  /** Default background music volume (0..1, where 0 starts paused) */
  ambientAudioVolume: z.number().min(0).max(1).default(0.35),
  /** Manual visitor walking speed (WASD) in meters per second */
  walkSpeed: z.number().min(0.3).max(5).optional(),
  /** Invert 1-finger touch camera look axes on mobile devices (default: false) */
  invertTouchControls: z.boolean().optional(),
  guidedTourEnabled: z.boolean().default(true),
  /** Automatically start the guided tour immediately upon entering the exhibition */
  autostartTour: z.boolean().default(false),
  /** Guided tour walking speed in meters per second (0 = guided tour disabled / not offered) */
  guidedTourSpeed: z.number().min(0).max(5).default(1.2),
  /** Guided tour dwell duration in seconds per artwork */
  guidedTourDwellSeconds: z.number().min(0).max(120).default(5),
  /** Guided tour rotation speed in degrees per second */
  guidedTourTurnSpeedDegPerSec: z.number().min(10).max(120).optional(),
  /** Lateral curve arc radius in meters for tight turns (0 = turn strictly in place) */
  guidedTourTurnArcMeters: z.number().min(0).max(2.5).optional(),
  /** Artwork ordering strategy for previous/next navigation and guided tour */
  tourOrderMode: tourOrderModeSchema.default('room_clockwise'),
  /** Auto-play per-artwork audio guide during guided tour */
  audioGuideAutoPlayInTour: z.boolean().optional(),
  /** Digital guestbook & visitor comments configuration */
  guestbookEnabled: z.boolean().optional(),
  guestbookModeration: z.enum(['auto_approve', 'require_approval']).optional(),
  artworkCommentsEnabled: z.boolean().optional(),
  /** Realtime multiplayer, avatars, chat & voice chat configuration */
  multiplayer: z
    .object({
      enabled: z.boolean().default(false),
      allowChat: z.boolean().default(true),
      allowVoice: z.boolean().default(false),
      maxParticipants: z.number().int().min(2).max(100).default(20),
      avatarStyle: multiplayerAvatarStyleSchema.default('minimal'),
    })
    .optional(),
  /** Automatic 3D wall/pedestal/floor title text below each artwork */
  artworkTitleText: artworkTitleTextConfigSchema.optional(),
});

export const exhibitionSeoConfigSchema = z.object({
  metaTitle: z.string().trim().max(160).nullable().optional(),
  metaDescription: z.string().trim().max(320).nullable().optional(),
  noIndex: z.boolean().default(false),
});

export const createExhibitionSchema = z.object({
  galleryId: uuidSchema,
  slug: slugSchema,
  title: z.string().min(1).max(240),
  subtitle: z.string().max(300).default(''),
  description: z.string().max(20000).default(''),
  posterAssetId: uuidSchema.nullable().optional(),
  status: exhibitionStatusSchema.default('draft'),
  startsAt: z.string().datetime().nullable().optional(),
  endsAt: z.string().datetime().nullable().optional(),
  visibility: exhibitionVisibilitySchema.default('public'),
  accessCode: z.string().min(4).max(100).nullable().optional(),
  isFeatured: z.boolean().default(false),
  commerceMode: exhibitionCommerceModeSchema.default('inquiry'),
  hidePrices: z.boolean().default(false),
  allowGeneralInquiries: z.boolean().default(true),
  purchaseTermsOverride: purchaseTermsConfigSchema.nullable().optional(),
  themeConfig: exhibitionThemeConfigSchema.default({}),
  sceneConfig: exhibitionSceneConfigSchema.default({}),
  seoConfig: exhibitionSeoConfigSchema.default({}),
});

// --- Exhibition Placement ---

export const placementTypeSchema = z.enum(['wall', 'floor', 'pedestal']);

export const spotlightConfigSchema = z.object({
  enabled: z.boolean().default(true),
  intensity: z.number().min(0).max(10).default(1.4),
  colorHex: hexColorSchema.default('#fff6e5'),
  angleDeg: z.number().min(5).max(120).default(45),
});

export const createPlacementSchema = z.object({
  exhibitionId: uuidSchema,
  artworkId: uuidSchema,
  placementType: placementTypeSchema.default('wall'),
  position: vector3Schema,
  rotation: vector3Schema.default({ x: 0, y: 0, z: 0 }),
  scaleOverride: z.number().positive().max(20).default(1),
  surfaceMeshName: z.string().max(200).nullable().optional(),
  frameIdOverride: uuidSchema.nullable().optional(),
  disableFrame: z.boolean().default(false),
  pedestalIdOverride: uuidSchema.nullable().optional(),
  disablePedestal: z.boolean().default(false),
  spotlightConfig: spotlightConfigSchema.nullable().optional(),
  tourOrder: z.number().int().nonnegative().nullable().optional(),
  curatorialNote: z.string().max(4000).nullable().optional(),
  audioGuideAssetIdOverride: uuidSchema.nullable().optional(),
});

// --- Inquiries & Newsletter ---

export const inquiryTypeSchema = z.enum(['purchase', 'info', 'viewing']);
export const inquiryStatusSchema = z.enum(['new', 'contacted', 'replied', 'reserved', 'won', 'lost', 'closed', 'spam']);

export const updateInquirySchema = z.object({
  status: inquiryStatusSchema.optional(),
  internalNotes: z.string().max(10000).optional(),
  offeredPriceCents: z.number().int().nonnegative().nullable().optional(),
  reservedUntil: z.string().datetime().nullable().optional(),
  assignedUserId: uuidSchema.nullable().optional(),
});

// --- Sales Ledger (Immutable Accounting Snapshots) ---

export const saleChannelSchema = z.enum(['inquiry', 'direct_stripe', 'external', 'offline']);
export const salePaymentStatusSchema = z.enum(['pending', 'paid', 'refunded', 'cancelled']);
export const artistPayoutStatusSchema = z.enum(['unpaid', 'scheduled', 'paid']);

export const createSaleSchema = z.object({
  channel: saleChannelSchema.default('inquiry'),
  exhibitionId: uuidSchema.nullable().optional(),
  artworkId: uuidSchema,
  inquiryId: uuidSchema.nullable().optional(),
  quantity: z.coerce.number().int().min(1).max(10000).default(1),
  currency: z.string().trim().length(3).default('EUR'),
  grossAmountCents: z.coerce.number().int().nonnegative(),
  shippingCents: z.coerce.number().int().nonnegative().default(0),
  taxRateBps: z.coerce.number().int().min(0).max(10000).optional(),
  paymentFeeCents: z.coerce.number().int().nonnegative().default(0),
  commissionBpsOverride: z.coerce.number().int().min(0).max(10000).nullable().optional(),
  commissionBaseOverride: commissionBaseSchema.nullable().optional(),
  buyerName: z.string().trim().min(1).max(200),
  buyerEmail: z.string().trim().email().nullable().or(z.literal('')).optional(),
  buyerCountry: z.string().trim().max(80).nullable().optional(),
  paymentStatus: salePaymentStatusSchema.default('paid'),
  artistPayoutStatus: artistPayoutStatusSchema.default('unpaid'),
  artistPayoutReference: z.string().trim().max(200).nullable().optional(),
  externalOrderId: z.string().trim().max(200).nullable().optional(),
  notes: z.string().max(4000).default(''),
  soldAt: z.string().datetime().optional(),
  markArtworkSold: z.boolean().default(true),
});

export const updateSaleSchema = z.object({
  paymentStatus: salePaymentStatusSchema.optional(),
  artistPayoutStatus: artistPayoutStatusSchema.optional(),
  artistPaidAt: z.string().datetime().nullable().optional(),
  artistPayoutReference: z.string().trim().max(200).nullable().optional(),
  notes: z.string().max(4000).optional(),
});

export const createInquirySchema = z.object({
  exhibitionId: uuidSchema,
  artworkId: uuidSchema,
  type: inquiryTypeSchema.default('info'),
  visitorName: z.string().min(1).max(160),
  visitorEmail: z.string().email(),
  visitorPhone: z.string().max(60).nullable().optional(),
  message: z.string().min(1).max(4000),
});

export const subscribeNewsletterSchema = z.object({
  email: z.string().email(),
  name: z.string().max(160).nullable().optional(),
  sourceExhibitionId: uuidSchema.nullable().optional(),
});

// --- Commerce Actions (extensible for V2 payment checkout) ---

export const commerceActionSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('inquiry'), label: z.string() }),
  z.object({ kind: z.literal('external_link'), label: z.string(), url: z.string().url() }),
  z.object({ kind: z.literal('checkout'), label: z.string(), provider: z.string() }),
]);

// --- Gallerist (Homepage / Gallery Owner) ---

export const galleristSeoConfigSchema = z.object({
  metaTitle: z.string().trim().max(160).nullable().optional(),
  metaDescription: z.string().trim().max(320).nullable().optional(),
  titleTemplate: z.string().trim().max(120).nullable().optional(),
  ogImageAssetId: uuidSchema.nullable().optional(),
  indexingEnabled: z.boolean().default(true),
  socialLinks: z.array(z.string().trim().url()).max(12).default([]),
  twitterHandle: z.string().trim().max(60).nullable().optional(),
});

export const createGalleristSchema = z.object({
  title: z.string().min(1).max(200),
  subtitle: z.string().max(300).default(''),
  ownerName: z.string().max(200).nullable().optional(),
  introHtml: z.string().max(50000).default(''),
  logoAssetId: uuidSchema.nullable().optional(),
  contactEmail: z.string().email().nullable().optional(),
  contactPhone: z.string().max(80).nullable().optional(),
  address: z.string().max(500).nullable().optional(),
  openingHours: z.string().max(300).nullable().optional(),
  website: z.string().url().nullable().optional(),
  imprintHtml: z.string().max(50000).default(''),
  isActive: z.boolean().default(true),
  themeConfig: exhibitionThemeConfigSchema.default({}),
  seoConfig: galleristSeoConfigSchema.default({}),
});

// --- Inferred Types ---

export type Vector3 = z.infer<typeof vector3Schema>;
export type MaterialConfig = z.infer<typeof materialConfigSchema>;
export type AssetKind = z.infer<typeof assetKindSchema>;
export type AssetVariants = z.infer<typeof assetVariantsSchema>;
export type FloorPreset = z.infer<typeof floorPresetSchema>;
export type WallPreset = z.infer<typeof wallPresetSchema>;
export type DecorationType = z.infer<typeof decorationTypeSchema>;
export type ProceduralDecorationKind = z.infer<typeof proceduralDecorationKindSchema>;
export type CreateDecorationInput = z.infer<typeof createDecorationSchema>;
export type GalleryDecorationRule = z.infer<typeof galleryDecorationRuleSchema>;
export type CreateDecorationPlacementInput = z.infer<typeof createDecorationPlacementSchema>;
export type CreateGalleryDecorationPlacementInput = z.infer<typeof createGalleryDecorationPlacementSchema>;
export type GalleryLayoutType = z.infer<typeof galleryLayoutTypeSchema>;
export type CeilingStyle = z.infer<typeof ceilingStyleSchema>;
export type ColumnStyle = z.infer<typeof columnStyleSchema>;
export type SkirtingStyle = z.infer<typeof skirtingStyleSchema>;
export type PortalFrameStyle = z.infer<typeof portalFrameStyleSchema>;
export type WindowStyle = z.infer<typeof windowStyleSchema>;
export type WindowGlazing = z.infer<typeof windowGlazingSchema>;
export type SkyboxPreset = z.infer<typeof skyboxPresetSchema>;
export type TrackStyle = z.infer<typeof trackStyleSchema>;
export type ShadowQuality = z.infer<typeof shadowQualitySchema>;
export type ProceduralGalleryConfig = z.infer<typeof proceduralGalleryConfigSchema>;
export type GalleryModelMetadata = z.infer<typeof galleryModelMetadataSchema>;
export type CreateGalleryInput = z.infer<typeof createGallerySchema>;
export type ArtistLink = z.infer<typeof artistLinkSchema>;
export type CreateArtistInput = z.infer<typeof createArtistSchema>;
export type CreateFrameInput = z.infer<typeof createFrameSchema>;
export type CreatePedestalInput = z.infer<typeof createPedestalSchema>;
export type CreateArtworkInput = z.infer<typeof createArtworkSchema>;
export type AmbientAudioTrack = z.infer<typeof ambientAudioTrackSchema>;
export type ExhibitionThemeConfig = z.infer<typeof exhibitionThemeConfigSchema>;
export type TourOrderMode = z.infer<typeof tourOrderModeSchema>;
export type ExhibitionSceneConfig = z.infer<typeof exhibitionSceneConfigSchema>;
export type ExhibitionSeoConfig = z.infer<typeof exhibitionSeoConfigSchema>;
export type CreateExhibitionInput = z.infer<typeof createExhibitionSchema>;
export type SpotlightConfig = z.infer<typeof spotlightConfigSchema>;
export type CreatePlacementInput = z.infer<typeof createPlacementSchema>;
export type CreateInquiryInput = z.infer<typeof createInquirySchema>;
export type GalleristSeoConfig = z.infer<typeof galleristSeoConfigSchema>;
export type CreateGalleristInput = z.infer<typeof createGalleristSchema>;
export type SubscribeNewsletterInput = z.infer<typeof subscribeNewsletterSchema>;
export type CommerceAction = z.infer<typeof commerceActionSchema>;

// --- Multi-User, Auth, Mail & Artist Portal Schemas ---

export const userRoleSchema = z.enum(['owner', 'staff', 'artist']);
export const userStatusSchema = z.enum(['invited', 'active', 'disabled']);
export const oauthProviderSchema = z.enum(['google', 'oidc']);
export const authTokenKindSchema = z.enum(['invite', 'magic_link', 'setup']);

export const emailTemplateKeySchema = z.enum([
  'master_layout',
  'artist_invite',
  'staff_invite',
  'magic_link',
  'inquiry_notification',
  'inquiry_confirmation',
  'newsletter_confirm',
  'call_for_works',
  'order_confirmation',
]);

export const emailLogStatusSchema = z.enum(['sent', 'failed']);

export const smtpConfigSchema = z.object({
  host: z.string().trim().default(''),
  port: z.coerce.number().int().min(1).max(65535).default(587),
  secure: z.boolean().default(false),
  user: z.string().trim().default(''),
  pass: z.string().default(''),
  from: z.string().trim().default(''),
});

export const oauthConfigSchema = z.object({
  googleClientId: z.string().trim().default(''),
  googleClientSecret: z.string().default(''),
  oidcIssuer: z.string().trim().default(''),
  oidcClientId: z.string().trim().default(''),
  oidcClientSecret: z.string().default(''),
  oidcDisplayName: z.string().trim().default('SSO'),
});

export const inviteUserSchema = z.object({
  email: z.string().trim().email(),
  name: z.string().trim().max(200).optional(),
  role: z.enum(['staff', 'artist']),
  artistId: z.string().uuid().optional(),
  locale: z.enum(['en', 'de']).optional(),
});

export const updateUserSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  role: userRoleSchema.optional(),
  status: userStatusSchema.optional(),
});

export const magicLinkRequestSchema = z.object({
  email: z.string().trim().email(),
  portal: z.enum(['backoffice', 'artist']).default('backoffice'),
});

export const acceptInviteSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  password: z.string().min(8).max(200),
});

export const firstRunSetupSchema = z.object({
  token: z.string().min(16).optional(),
  email: z.string().trim().email(),
  name: z.string().trim().min(1).max(200),
  password: z.string().min(8).max(200),
});

export const updateEmailTemplateSchema = z.object({
  subject: z.string().trim().min(1).max(300),
  bodyHtml: z.string().min(1).max(100_000),
});

export const previewEmailTemplateSchema = z.object({
  key: emailTemplateKeySchema,
  locale: z.enum(['en', 'de']).default('en'),
  subject: z.string().optional(),
  bodyHtml: z.string().optional(),
});

export const sendTestEmailSchema = z.object({
  to: z.string().trim().email(),
  templateKey: emailTemplateKeySchema.optional(),
  locale: z.enum(['en', 'de']).default('en'),
});

export const createExhibitionCallSchema = z.object({
  artistId: z.string().uuid(),
  message: z.string().max(4000).default(''),
  maxWorks: z.coerce.number().int().positive().max(200).nullable().optional(),
  deadlineAt: z.string().datetime().nullable().optional(),
  allow3dPreview: z.boolean().default(true),
  commissionBpsOverride: z.coerce.number().int().min(0).max(10000).nullable().optional(),
  participationFeeCents: z.coerce.number().int().nonnegative().nullable().optional(),
  sendEmail: z.boolean().default(true),
});

export const submitArtworkToCallSchema = z.object({
  artworkId: z.string().uuid(),
  artistNote: z.string().max(2000).default(''),
});

export const updateArtistSelfProfileSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  shortBio: z.string().max(5000).optional(),
  bio: z.string().max(50000).optional(),
  avatarAssetId: z.string().uuid().nullable().optional(),
  website: z.string().url().nullable().or(z.literal('')).optional(),
  socialLinks: z.record(z.string()).optional(),
  externalLinks: z
    .array(
      z.object({
        label: z.string().min(1).max(100),
        url: z.string().url(),
      }),
    )
    .optional(),
  location: z.string().max(200).nullable().optional(),
  birthYear: z.number().int().min(1000).max(2100).nullable().optional(),
});

export type UserRole = z.infer<typeof userRoleSchema>;
export type UserStatus = z.infer<typeof userStatusSchema>;
export type OAuthProvider = z.infer<typeof oauthProviderSchema>;
export type AuthTokenKind = z.infer<typeof authTokenKindSchema>;
export type EmailTemplateKey = z.infer<typeof emailTemplateKeySchema>;
export type EmailLogStatus = z.infer<typeof emailLogStatusSchema>;
export type SmtpConfig = z.infer<typeof smtpConfigSchema>;
export type OAuthConfig = z.infer<typeof oauthConfigSchema>;
export type InviteUserInput = z.infer<typeof inviteUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
export type CreateExhibitionCallInput = z.infer<typeof createExhibitionCallSchema>;
export type SubmitArtworkToCallInput = z.infer<typeof submitArtworkToCallSchema>;
export type UpdateArtistSelfProfileInput = z.infer<typeof updateArtistSelfProfileSchema>;
export type CommissionBase = z.infer<typeof commissionBaseSchema>;
export type ExhibitionCommerceMode = z.infer<typeof exhibitionCommerceModeSchema>;
export type PurchaseTermsConfig = z.infer<typeof purchaseTermsConfigSchema>;
export type CommerceSettings = z.infer<typeof commerceSettingsSchema>;
export type InquiryStatus = z.infer<typeof inquiryStatusSchema>;
export type UpdateInquiryInput = z.infer<typeof updateInquirySchema>;
export type SaleChannel = z.infer<typeof saleChannelSchema>;
export type SalePaymentStatus = z.infer<typeof salePaymentStatusSchema>;
export type ArtistPayoutStatus = z.infer<typeof artistPayoutStatusSchema>;
export type CreateSaleInput = z.infer<typeof createSaleSchema>;
export type UpdateSaleInput = z.infer<typeof updateSaleSchema>;
export type AnalyticsEventType = z.infer<typeof analyticsEventTypeSchema>;
export type TrackAnalyticsEventInput = z.infer<typeof trackAnalyticsEventSchema>;
export type WebhookEventType = z.infer<typeof webhookEventTypeSchema>;
export type InboundExternalSaleInput = z.infer<typeof inboundExternalSaleSchema>;
export const guestbookStatusSchema = z.enum(['pending', 'approved', 'hidden']);

export const createGuestbookEntrySchema = z.object({
  artworkId: uuidSchema.nullable().optional(),
  authorName: z.string().trim().min(1).max(120),
  authorLocation: z.string().trim().max(120).nullable().optional(),
  message: z.string().trim().min(2).max(2000),
  honeypot: z.string().max(0).optional(),
});

export const updateGuestbookEntrySchema = z.object({
  status: guestbookStatusSchema,
});

export type MultiplayerAvatarStyle = z.infer<typeof multiplayerAvatarStyleSchema>;
export type ArtworkTitleTextAlign = z.infer<typeof artworkTitleTextAlignSchema>;
export type ArtworkTitleTextConfig = z.infer<typeof artworkTitleTextConfigSchema>;
export type DecorationHotspotConfig = z.infer<typeof decorationHotspotConfigSchema>;
export type GuestbookStatus = z.infer<typeof guestbookStatusSchema>;
export type CreateGuestbookEntryInput = z.infer<typeof createGuestbookEntrySchema>;
export type CreateStripeCheckoutInput = z.infer<typeof createStripeCheckoutSchema>;
