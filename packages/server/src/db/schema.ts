import {
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import type {
  AISettings,
  ArtistLink,
  AssetVariants,
  CommerceSettings,
  DecorationHotspotConfig,
  ExhibitionSceneConfig,
  ExhibitionSeoConfig,
  ExhibitionThemeConfig,
  GalleristSeoConfig,
  GalleryModelMetadata,
  MaterialConfig,
  OAuthConfig,
  ProceduralGalleryConfig,
  PurchaseTermsConfig,
  SmtpConfig,
  SpotlightConfig,
  Vector3,
} from '@art-gallery/shared';

// --- Enums ---

export const assetKindEnum = pgEnum('asset_kind', ['image', 'model_gltf', 'texture', 'font', 'audio', 'video']);
export const galleryModelTypeEnum = pgEnum('gallery_model_type', ['procedural', 'gltf']);
export const frameTypeEnum = pgEnum('frame_type', ['procedural', 'gltf']);
export const frameProfileShapeEnum = pgEnum('frame_profile_shape', ['flat', 'beveled', 'shadow_gap', 'ornate']);
export const pedestalTypeEnum = pgEnum('pedestal_type', ['procedural', 'gltf']);
export const pedestalShapeEnum = pgEnum('pedestal_shape', ['box', 'cylinder']);
export const decorationTypeEnum = pgEnum('decoration_type', ['gltf', 'procedural', 'decal', 'video', 'text_mesh']);
export const proceduralDecorationKindEnum = pgEnum('procedural_decoration_kind', [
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
export const artworkKindEnum = pgEnum('artwork_kind', ['painting', 'sculpture', 'video']);
export const guestbookStatusEnum = pgEnum('guestbook_status', ['pending', 'approved', 'hidden']);
export const saleStatusEnum = pgEnum('sale_status', ['for_sale', 'not_for_sale', 'reserved', 'sold']);
export const exhibitionStatusEnum = pgEnum('exhibition_status', ['draft', 'scheduled', 'published', 'archived']);
export const exhibitionVisibilityEnum = pgEnum('exhibition_visibility', ['public', 'unlisted', 'password']);
export const exhibitionCommerceModeEnum = pgEnum('exhibition_commerce_mode', [
  'showcase',
  'inquiry',
  'external',
  'direct_stripe',
  'mixed',
]);
export const commissionBaseEnum = pgEnum('commission_base', ['gross', 'net_after_tax', 'net_after_fees']);
export const placementTypeEnum = pgEnum('placement_type', ['wall', 'floor', 'pedestal']);
export const inquiryTypeEnum = pgEnum('inquiry_type', ['purchase', 'info', 'viewing']);
export const inquiryStatusEnum = pgEnum('inquiry_status', [
  'new',
  'contacted',
  'replied',
  'reserved',
  'won',
  'lost',
  'closed',
  'spam',
]);
export const saleChannelEnum = pgEnum('sale_channel', ['inquiry', 'direct_stripe', 'external', 'offline']);
export const salePaymentStatusEnum = pgEnum('sale_payment_status', ['pending', 'paid', 'refunded', 'cancelled']);
export const artistPayoutStatusEnum = pgEnum('artist_payout_status', ['unpaid', 'scheduled', 'paid']);
export const analyticsEventTypeEnum = pgEnum('analytics_event_type', [
  'exhibition_view',
  'artwork_inspect',
  'artwork_like',
  'inquiry_start',
  'inquiry_submit',
  'external_buy_click',
  'checkout_start',
  'checkout_complete',
]);
export const subscriberStatusEnum = pgEnum('subscriber_status', ['pending', 'confirmed', 'unsubscribed']);
export const userRoleEnum = pgEnum('user_role', ['owner', 'staff', 'artist']);
export const userStatusEnum = pgEnum('user_status', ['invited', 'active', 'disabled']);
export const oauthProviderEnum = pgEnum('oauth_provider', ['google', 'oidc']);
export const authTokenKindEnum = pgEnum('auth_token_kind', ['invite', 'magic_link', 'setup']);
export const emailLogStatusEnum = pgEnum('email_log_status', ['sent', 'failed']);

// --- Tables ---

export const assets = pgTable('assets', {
  id: uuid('id').defaultRandom().primaryKey(),
  kind: assetKindEnum('kind').notNull(),
  storageKey: text('storage_key').notNull(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  name: text('name'),
  originalFilename: text('original_filename').notNull(),
  widthPx: integer('width_px'),
  heightPx: integer('height_px'),
  variants: jsonb('variants').$type<AssetVariants>().notNull().default({}),
  sha256: text('sha256').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const galleries = pgTable('galleries', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  description: text('description').notNull().default(''),
  modelType: galleryModelTypeEnum('model_type').notNull().default('procedural'),
  proceduralConfig: jsonb('procedural_config').$type<ProceduralGalleryConfig>(),
  modelAssetId: uuid('model_asset_id').references(() => assets.id, { onDelete: 'set null' }),
  modelMetadata: jsonb('model_metadata').$type<GalleryModelMetadata>().notNull(),
  previewAssetId: uuid('preview_asset_id').references(() => assets.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const artists = pgTable('artists', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  shortBio: text('short_bio').notNull().default(''),
  bio: text('bio').notNull().default(''),
  avatarAssetId: uuid('avatar_asset_id').references(() => assets.id, { onDelete: 'set null' }),
  website: text('website'),
  email: text('email'),
  socialLinks: jsonb('social_links').$type<Record<string, string>>().notNull().default({}),
  externalLinks: jsonb('external_links').$type<ArtistLink[]>().notNull().default([]),
  location: text('location'),
  birthYear: integer('birth_year'),
  defaultCommissionBps: integer('default_commission_bps'),
  commissionBase: commissionBaseEnum('commission_base'),
  agreementNote: text('agreement_note').notNull().default(''),
  agreementAssetId: uuid('agreement_asset_id').references(() => assets.id, { onDelete: 'set null' }),
  externalId: text('external_id'),
  externalSource: text('external_source'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const frames = pgTable('frames', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  type: frameTypeEnum('type').notNull().default('procedural'),
  profileShape: frameProfileShapeEnum('profile_shape').notNull().default('beveled'),
  profileWidthCm: doublePrecision('profile_width_cm').notNull().default(3),
  profileDepthCm: doublePrecision('profile_depth_cm').notNull().default(3.5),
  rabbetDepthCm: doublePrecision('rabbet_depth_cm').notNull().default(0.8),
  paddingCm: doublePrecision('padding_cm').notNull().default(0),
  matboardWidthCm: doublePrecision('matboard_width_cm').notNull().default(0),
  matboardColor: text('matboard_color').notNull().default('#f7f5ef'),
  hasGlass: boolean('has_glass').notNull().default(false),
  materialConfig: jsonb('material_config').$type<MaterialConfig>().notNull(),
  modelAssetId: uuid('model_asset_id').references(() => assets.id, { onDelete: 'set null' }),
  previewAssetId: uuid('preview_asset_id').references(() => assets.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const pedestals = pgTable('pedestals', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  type: pedestalTypeEnum('type').notNull().default('procedural'),
  shape: pedestalShapeEnum('shape').notNull().default('box'),
  widthCm: doublePrecision('width_cm').notNull().default(50),
  depthCm: doublePrecision('depth_cm').notNull().default(50),
  heightCm: doublePrecision('height_cm').notNull().default(100),
  materialConfig: jsonb('material_config').$type<MaterialConfig>().notNull(),
  modelAssetId: uuid('model_asset_id').references(() => assets.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const decorations = pgTable('decorations', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  type: decorationTypeEnum('type').notNull().default('gltf'),
  proceduralKind: proceduralDecorationKindEnum('procedural_kind'),
  modelAssetId: uuid('model_asset_id').references(() => assets.id, { onDelete: 'set null' }),
  textureAssetId: uuid('texture_asset_id').references(() => assets.id, { onDelete: 'set null' }),
  videoAssetId: uuid('video_asset_id').references(() => assets.id, { onDelete: 'set null' }),
  videoLoop: boolean('video_loop').notNull().default(true),
  videoMuted: boolean('video_muted').notNull().default(true),
  videoAutoplay: boolean('video_autoplay').notNull().default(true),
  decalWidthMeters: doublePrecision('decal_width_meters').notNull().default(1.2),
  decalHeightMeters: doublePrecision('decal_height_meters').notNull().default(1.2),
  decalOpacity: doublePrecision('decal_opacity').notNull().default(1),
  decalTintColor: text('decal_tint_color').notNull().default('#ffffff'),
  textContent: text('text_content'),
  textFont: text('text_font'),
  textSize: doublePrecision('text_size').notNull().default(0.45),
  textDepth: doublePrecision('text_depth').notNull().default(0.06),
  textResolution: integer('text_resolution').notNull().default(8),
  materialConfig: jsonb('material_config').$type<MaterialConfig | null>(),
  hotspotConfig: jsonb('hotspot_config').$type<DecorationHotspotConfig | null>(),
  collidable: boolean('collidable').notNull().default(true),
  scale: doublePrecision('scale').notNull().default(1),
  alignX: doublePrecision('align_x').notNull().default(0.5),
  alignZ: doublePrecision('align_z').notNull().default(0.5),
  rotationYDeg: doublePrecision('rotation_y_deg').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const artworks = pgTable('artworks', {
  id: uuid('id').defaultRandom().primaryKey(),
  artistId: uuid('artist_id')
    .notNull()
    .references(() => artists.id, { onDelete: 'restrict' }),
  title: text('title').notNull(),
  slug: text('slug').notNull().unique(),
  workNumber: text('work_number'),
  kind: artworkKindEnum('kind').notNull().default('painting'),
  description: text('description').notNull().default(''),
  year: text('year'),
  medium: text('medium'),
  edition: text('edition'),
  editionSize: integer('edition_size').notNull().default(1),
  editionSoldCount: integer('edition_sold_count').notNull().default(0),
  tags: jsonb('tags').$type<string[]>().notNull().default([]),
  widthCm: doublePrecision('width_cm').notNull(),
  heightCm: doublePrecision('height_cm').notNull(),
  depthCm: doublePrecision('depth_cm').notNull().default(3),
  cornerRadiusMm: doublePrecision('corner_radius_mm').notNull().default(3),
  canvasColor: text('canvas_color').notNull().default('#e6e2d8'),
  weightKg: doublePrecision('weight_kg'),
  primaryAssetId: uuid('primary_asset_id')
    .notNull()
    .references(() => assets.id, { onDelete: 'restrict' }),
  galleryAssetIds: jsonb('gallery_asset_ids').$type<string[]>().notNull().default([]),
  audioGuideAssetId: uuid('audio_guide_asset_id').references(() => assets.id, { onDelete: 'set null' }),
  defaultFrameId: uuid('default_frame_id').references(() => frames.id, { onDelete: 'set null' }),
  defaultPedestalId: uuid('default_pedestal_id').references(() => pedestals.id, { onDelete: 'set null' }),
  saleStatus: saleStatusEnum('sale_status').notNull().default('not_for_sale'),
  priceCents: integer('price_cents'),
  currency: text('currency').notNull().default('EUR'),
  showPrice: boolean('show_price').notNull().default(true),
  externalBuyUrl: text('external_buy_url'),
  inquiryEnabled: boolean('inquiry_enabled').notNull().default(true),
  shippingCostCents: integer('shipping_cost_cents'),
  directBuyEnabled: boolean('direct_buy_enabled').notNull().default(false),
  softReservedUntil: timestamp('soft_reserved_until', { withTimezone: true }),
  softReservedSessionId: text('soft_reserved_session_id'),
  likesCount: integer('likes_count').notNull().default(0),
  externalId: text('external_id'),
  externalSource: text('external_source'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const exhibitions = pgTable('exhibitions', {
  id: uuid('id').defaultRandom().primaryKey(),
  galleryId: uuid('gallery_id')
    .notNull()
    .references(() => galleries.id, { onDelete: 'restrict' }),
  slug: text('slug').notNull().unique(),
  title: text('title').notNull(),
  subtitle: text('subtitle').notNull().default(''),
  description: text('description').notNull().default(''),
  posterAssetId: uuid('poster_asset_id').references(() => assets.id, { onDelete: 'set null' }),
  status: exhibitionStatusEnum('status').notNull().default('draft'),
  startsAt: timestamp('starts_at', { withTimezone: true }),
  endsAt: timestamp('ends_at', { withTimezone: true }),
  visibility: exhibitionVisibilityEnum('visibility').notNull().default('public'),
  accessCodeHash: text('access_code_hash'),
  isFeatured: boolean('is_featured').notNull().default(false),
  commerceMode: exhibitionCommerceModeEnum('commerce_mode').notNull().default('inquiry'),
  hidePrices: boolean('hide_prices').notNull().default(false),
  allowGeneralInquiries: boolean('allow_general_inquiries').notNull().default(true),
  purchaseTermsOverride: jsonb('purchase_terms_override').$type<PurchaseTermsConfig>(),
  themeConfig: jsonb('theme_config').$type<ExhibitionThemeConfig>().notNull(),
  sceneConfig: jsonb('scene_config').$type<ExhibitionSceneConfig>().notNull(),
  seoConfig: jsonb('seo_config').$type<ExhibitionSeoConfig>(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const exhibitionPlacements = pgTable('exhibition_placements', {
  id: uuid('id').defaultRandom().primaryKey(),
  exhibitionId: uuid('exhibition_id')
    .notNull()
    .references(() => exhibitions.id, { onDelete: 'cascade' }),
  artworkId: uuid('artwork_id')
    .notNull()
    .references(() => artworks.id, { onDelete: 'cascade' }),
  placementType: placementTypeEnum('placement_type').notNull().default('wall'),
  position: jsonb('position').$type<Vector3>().notNull(),
  rotation: jsonb('rotation').$type<Vector3>().notNull(),
  scaleOverride: doublePrecision('scale_override').notNull().default(1),
  surfaceMeshName: text('surface_mesh_name'),
  frameIdOverride: uuid('frame_id_override').references(() => frames.id, { onDelete: 'set null' }),
  disableFrame: boolean('disable_frame').notNull().default(false),
  pedestalIdOverride: uuid('pedestal_id_override').references(() => pedestals.id, { onDelete: 'set null' }),
  disablePedestal: boolean('disable_pedestal').notNull().default(false),
  spotlightConfig: jsonb('spotlight_config').$type<SpotlightConfig>(),
  tourOrder: integer('tour_order'),
  curatorialNote: text('curatorial_note'),
  audioGuideAssetIdOverride: uuid('audio_guide_asset_id_override').references(() => assets.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const exhibitionDecorationPlacements = pgTable('exhibition_decoration_placements', {
  id: uuid('id').defaultRandom().primaryKey(),
  exhibitionId: uuid('exhibition_id')
    .notNull()
    .references(() => exhibitions.id, { onDelete: 'cascade' }),
  decorationId: uuid('decoration_id')
    .notNull()
    .references(() => decorations.id, { onDelete: 'cascade' }),
  position: jsonb('position').$type<Vector3>().notNull(),
  rotation: jsonb('rotation').$type<Vector3>().notNull(),
  surfaceNormal: jsonb('surface_normal').$type<Vector3 | null>(),
  scaleOverride: doublePrecision('scale_override').notNull().default(1),
  hotspotOverride: jsonb('hotspot_override').$type<DecorationHotspotConfig | null>(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const galleryDecorationPlacements = pgTable('gallery_decoration_placements', {
  id: uuid('id').defaultRandom().primaryKey(),
  galleryId: uuid('gallery_id')
    .notNull()
    .references(() => galleries.id, { onDelete: 'cascade' }),
  decorationId: uuid('decoration_id')
    .notNull()
    .references(() => decorations.id, { onDelete: 'cascade' }),
  position: jsonb('position').$type<Vector3>().notNull(),
  rotation: jsonb('rotation').$type<Vector3>().notNull(),
  surfaceNormal: jsonb('surface_normal').$type<Vector3 | null>(),
  scaleOverride: doublePrecision('scale_override').notNull().default(1),
  hotspotOverride: jsonb('hotspot_override').$type<DecorationHotspotConfig | null>(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const guestbookEntries = pgTable('guestbook_entries', {
  id: uuid('id').defaultRandom().primaryKey(),
  exhibitionId: uuid('exhibition_id')
    .notNull()
    .references(() => exhibitions.id, { onDelete: 'cascade' }),
  artworkId: uuid('artwork_id').references(() => artworks.id, { onDelete: 'cascade' }),
  authorName: text('author_name').notNull(),
  authorLocation: text('author_location'),
  message: text('message').notNull(),
  status: guestbookStatusEnum('status').notNull().default('approved'),
  visitorHash: text('visitor_hash').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const artworkLikes = pgTable(
  'artwork_likes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    artworkId: uuid('artwork_id')
      .notNull()
      .references(() => artworks.id, { onDelete: 'cascade' }),
    exhibitionId: uuid('exhibition_id').references(() => exhibitions.id, { onDelete: 'set null' }),
    visitorHash: text('visitor_hash').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('artwork_likes_artwork_visitor_uidx').on(table.artworkId, table.visitorHash)],
);

export const inquiries = pgTable('inquiries', {
  id: uuid('id').defaultRandom().primaryKey(),
  exhibitionId: uuid('exhibition_id')
    .notNull()
    .references(() => exhibitions.id, { onDelete: 'cascade' }),
  artworkId: uuid('artwork_id')
    .notNull()
    .references(() => artworks.id, { onDelete: 'cascade' }),
  type: inquiryTypeEnum('type').notNull().default('info'),
  visitorName: text('visitor_name').notNull(),
  visitorEmail: text('visitor_email').notNull(),
  visitorPhone: text('visitor_phone'),
  message: text('message').notNull(),
  status: inquiryStatusEnum('status').notNull().default('new'),
  internalNotes: text('internal_notes').notNull().default(''),
  offeredPriceCents: integer('offered_price_cents'),
  reservedUntil: timestamp('reserved_until', { withTimezone: true }),
  assignedUserId: uuid('assigned_user_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const newsletterSubscribers = pgTable('newsletter_subscribers', {
  id: uuid('id').defaultRandom().primaryKey(),
  email: text('email').notNull().unique(),
  name: text('name'),
  status: subscriberStatusEnum('status').notNull().default('pending'),
  confirmToken: text('confirm_token').notNull(),
  unsubscribeToken: text('unsubscribe_token').notNull(),
  sourceExhibitionId: uuid('source_exhibition_id').references(() => exhibitions.id, { onDelete: 'set null' }),
  confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const instanceSettings = pgTable('instance_settings', {
  id: integer('id').primaryKey().default(1),
  galleryTitle: text('gallery_title').notNull().default('3D Art Gallery'),
  defaultLocale: text('default_locale').notNull().default('de'),
  imprintUrl: text('imprint_url'),
  privacyPolicyUrl: text('privacy_policy_url'),
  defaultThemeConfig: jsonb('default_theme_config').$type<ExhibitionThemeConfig>(),
  webhookUrls: jsonb('webhook_urls').$type<string[]>().notNull().default([]),
  smtpConfig: jsonb('smtp_config').$type<SmtpConfig>(),
  oauthConfig: jsonb('oauth_config').$type<OAuthConfig>(),
  commerceSettings: jsonb('commerce_settings').$type<CommerceSettings>(),
  aiSettings: jsonb('ai_settings').$type<AISettings>(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const gallerists = pgTable('gallerists', {
  id: uuid('id').defaultRandom().primaryKey(),
  title: text('title').notNull(),
  subtitle: text('subtitle').notNull().default(''),
  ownerName: text('owner_name'),
  introHtml: text('intro_html').notNull().default(''),
  logoAssetId: uuid('logo_asset_id').references(() => assets.id, { onDelete: 'set null' }),
  contactEmail: text('contact_email'),
  contactPhone: text('contact_phone'),
  address: text('address'),
  openingHours: text('opening_hours'),
  website: text('website'),
  imprintHtml: text('imprint_html').notNull().default(''),
  isActive: boolean('is_active').notNull().default(true),
  themeConfig: jsonb('theme_config').$type<ExhibitionThemeConfig>().notNull(),
  seoConfig: jsonb('seo_config').$type<GalleristSeoConfig>(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// --- Multi-User, Auth, Mail & Artist Call Tables ---

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  email: text('email').notNull().unique(),
  name: text('name').notNull().default(''),
  role: userRoleEnum('role').notNull().default('staff'),
  status: userStatusEnum('status').notNull().default('active'),
  passwordHash: text('password_hash'),
  artistId: uuid('artist_id')
    .unique()
    .references(() => artists.id, { onDelete: 'set null' }),
  locale: text('locale').notNull().default('en'),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const oauthAccounts = pgTable(
  'oauth_accounts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    provider: oauthProviderEnum('provider').notNull(),
    providerAccountId: text('provider_account_id').notNull(),
    email: text('email').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('oauth_accounts_provider_account_uidx').on(table.provider, table.providerAccountId)],
);

export const sessions = pgTable('sessions', {
  id: text('id').primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  userAgent: text('user_agent'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const authTokens = pgTable('auth_tokens', {
  id: uuid('id').defaultRandom().primaryKey(),
  kind: authTokenKindEnum('kind').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  email: text('email').notNull(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
  role: userRoleEnum('role'),
  artistId: uuid('artist_id').references(() => artists.id, { onDelete: 'cascade' }),
  invitedByUserId: uuid('invited_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const emailTemplates = pgTable(
  'email_templates',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    key: text('key').notNull(),
    locale: text('locale').notNull(),
    subject: text('subject').notNull(),
    bodyHtml: text('body_html').notNull(),
    updatedByUserId: uuid('updated_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('email_templates_key_locale_uidx').on(table.key, table.locale)],
);

export const emailLogs = pgTable('email_logs', {
  id: uuid('id').defaultRandom().primaryKey(),
  templateKey: text('template_key').notNull(),
  recipientEmail: text('recipient_email').notNull(),
  subject: text('subject').notNull(),
  status: emailLogStatusEnum('status').notNull(),
  errorMessage: text('error_message'),
  payloadJson: jsonb('payload_json').$type<Record<string, unknown>>(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const exhibitionArtistCalls = pgTable(
  'exhibition_artist_calls',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    exhibitionId: uuid('exhibition_id')
      .notNull()
      .references(() => exhibitions.id, { onDelete: 'cascade' }),
    artistId: uuid('artist_id')
      .notNull()
      .references(() => artists.id, { onDelete: 'cascade' }),
    message: text('message').notNull().default(''),
    maxWorks: integer('max_works'),
    deadlineAt: timestamp('deadline_at', { withTimezone: true }),
    allow3dPreview: boolean('allow_3d_preview').notNull().default(true),
    commissionBpsOverride: integer('commission_bps_override'),
    participationFeeCents: integer('participation_fee_cents'),
    termsAcceptedAt: timestamp('terms_accepted_at', { withTimezone: true }),
    invitedAt: timestamp('invited_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('exhibition_artist_calls_exhibition_artist_uidx').on(table.exhibitionId, table.artistId)],
);

export const exhibitionCallSubmissions = pgTable(
  'exhibition_call_submissions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    callId: uuid('call_id')
      .notNull()
      .references(() => exhibitionArtistCalls.id, { onDelete: 'cascade' }),
    artworkId: uuid('artwork_id')
      .notNull()
      .references(() => artworks.id, { onDelete: 'cascade' }),
    artistNote: text('artist_note').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('exhibition_call_submissions_call_artwork_uidx').on(table.callId, table.artworkId)],
);

// --- Sales Ledger (Immutable Accounting Snapshots) ---

export const sales = pgTable('sales', {
  id: uuid('id').defaultRandom().primaryKey(),
  saleNumber: text('sale_number').notNull().unique(),
  channel: saleChannelEnum('channel').notNull().default('inquiry'),
  exhibitionId: uuid('exhibition_id').references(() => exhibitions.id, { onDelete: 'set null' }),
  artworkId: uuid('artwork_id')
    .notNull()
    .references(() => artworks.id, { onDelete: 'restrict' }),
  artistId: uuid('artist_id')
    .notNull()
    .references(() => artists.id, { onDelete: 'restrict' }),
  inquiryId: uuid('inquiry_id').references(() => inquiries.id, { onDelete: 'set null' }),
  quantity: integer('quantity').notNull().default(1),
  currency: text('currency').notNull().default('EUR'),
  grossAmountCents: integer('gross_amount_cents').notNull(),
  netAmountCents: integer('net_amount_cents').notNull(),
  shippingCents: integer('shipping_cents').notNull().default(0),
  taxRateBps: integer('tax_rate_bps').notNull().default(0),
  taxAmountCents: integer('tax_amount_cents').notNull().default(0),
  paymentFeeCents: integer('payment_fee_cents').notNull().default(0),
  commissionBpsApplied: integer('commission_bps_applied').notNull(),
  commissionBaseApplied: commissionBaseEnum('commission_base_applied').notNull().default('net_after_tax'),
  galleryShareCents: integer('gallery_share_cents').notNull(),
  artistShareCents: integer('artist_share_cents').notNull(),
  buyerName: text('buyer_name').notNull(),
  buyerEmail: text('buyer_email'),
  buyerCountry: text('buyer_country'),
  paymentStatus: salePaymentStatusEnum('payment_status').notNull().default('paid'),
  artistPayoutStatus: artistPayoutStatusEnum('artist_payout_status').notNull().default('unpaid'),
  artistPaidAt: timestamp('artist_paid_at', { withTimezone: true }),
  artistPayoutReference: text('artist_payout_reference'),
  externalOrderId: text('external_order_id'),
  notes: text('notes').notNull().default(''),
  soldAt: timestamp('sold_at', { withTimezone: true }).defaultNow().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// --- Privacy-First Analytics Events (Cookie-Free Daily Hash) ---

export const analyticsEvents = pgTable('analytics_events', {
  id: uuid('id').defaultRandom().primaryKey(),
  eventType: analyticsEventTypeEnum('event_type').notNull(),
  exhibitionId: uuid('exhibition_id').references(() => exhibitions.id, { onDelete: 'cascade' }),
  artworkId: uuid('artwork_id').references(() => artworks.id, { onDelete: 'cascade' }),
  artistId: uuid('artist_id').references(() => artists.id, { onDelete: 'set null' }),
  visitorDailyHash: text('visitor_daily_hash').notNull(),
  durationSec: integer('duration_sec'),
  referrerDomain: text('referrer_domain'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});
