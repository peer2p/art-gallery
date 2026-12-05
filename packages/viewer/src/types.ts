import type {
  DecorationHotspotConfig,
  ExhibitionCommerceMode,
  ExhibitionSceneConfig,
  ExhibitionSeoConfig,
  ExhibitionThemeConfig,
  GalleristSeoConfig,
  GalleryModelMetadata,
  MaterialConfig,
  ProceduralDecorationKind,
  ProceduralGalleryConfig,
  PurchaseTermsConfig,
  SpotlightConfig,
  Vector3,
} from '@art-gallery/shared';

export interface ExhibitionListItem {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  description: string;
  startsAt: string | null;
  endsAt: string | null;
  isFeatured: boolean;
  posterUrl: string | null;
  themeConfig: ExhibitionThemeConfig;
}

export interface PublicGallerist {
  id: string;
  title: string;
  subtitle: string;
  ownerName: string | null;
  introHtml: string;
  logoUrl: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  address: string | null;
  openingHours: string | null;
  website: string | null;
  imprintHtml: string;
  themeConfig: ExhibitionThemeConfig;
  seoConfig?: GalleristSeoConfig | null;
  seoOgImageUrl?: string | null;
}

export interface FrameSpec {
  id: string;
  name: string;
  type: 'procedural' | 'gltf';
  profileShape: 'flat' | 'beveled' | 'shadow_gap' | 'ornate';
  profileWidthCm: number;
  profileDepthCm: number;
  rabbetDepthCm: number;
  paddingCm?: number;
  matboardWidthCm: number;
  matboardColor: string;
  hasGlass: boolean;
  materialConfig: MaterialConfig;
}

export interface PedestalSpec {
  id: string;
  name: string;
  type: 'procedural' | 'gltf';
  shape: 'box' | 'cylinder';
  widthCm: number;
  depthCm: number;
  heightCm: number;
  materialConfig: MaterialConfig;
}

export interface ArtistSpec {
  id: string;
  name: string;
  slug: string;
  shortBio: string;
  bio: string;
  avatarUrl?: string | null;
  website: string | null;
  externalLinks?: { label: string; url: string }[];
  location: string | null;
}

export interface ArtworkSpec {
  id: string;
  artistId: string;
  title: string;
  slug: string;
  workNumber?: string | null;
  kind: 'painting' | 'sculpture' | 'video';
  description: string;
  year: string | null;
  medium: string | null;
  edition: string | null;
  editionSize?: number;
  editionSoldCount?: number;
  tags: string[];
  widthCm: number;
  heightCm: number;
  depthCm: number;
  cornerRadiusMm?: number;
  canvasColor?: string;
  primaryAssetUrl: string | null;
  thumbnailUrl?: string | null;
  galleryAssetUrls: string[];
  audioGuideUrl?: string | null;
  saleStatus: 'for_sale' | 'not_for_sale' | 'reserved' | 'sold';
  priceCents: number | null;
  currency: string;
  showPrice: boolean;
  externalBuyUrl: string | null;
  inquiryEnabled: boolean;
  shippingCostCents?: number | null;
  directBuyEnabled?: boolean;
  isSoftReserved?: boolean;
  likesCount: number;
  /** Optional procedural demo color palette when no uploaded asset URL exists */
  demoPalette?: [string, string, string];
}

export interface ResolvedPlacement {
  id: string;
  exhibitionId: string;
  artworkId: string;
  placementType: 'wall' | 'floor' | 'pedestal';
  position: Vector3;
  rotation: Vector3;
  scaleOverride: number;
  surfaceMeshName: string | null;
  spotlightConfig: SpotlightConfig | null;
  tourOrder: number | null;
  curatorialNote: string | null;
  audioGuideUrl?: string | null;
  artwork: ArtworkSpec;
  artist: ArtistSpec | null;
  frame: FrameSpec | null;
  pedestal: PedestalSpec | null;
}

export interface DecorationSpec {
  id: string;
  name: string;
  type: 'gltf' | 'procedural' | 'decal' | 'video' | 'text_mesh';
  proceduralKind: ProceduralDecorationKind | null;
  modelAssetUrl: string | null;
  textureAssetUrl?: string | null;
  videoAssetUrl?: string | null;
  videoLoop?: boolean;
  videoMuted?: boolean;
  videoAutoplay?: boolean;
  decalWidthMeters?: number;
  decalHeightMeters?: number;
  decalOpacity?: number;
  decalTintColor?: string;
  textContent?: string | null;
  textFont?: string | null;
  textSize?: number;
  textDepth?: number;
  textResolution?: number;
  materialConfig?: MaterialConfig | null;
  hotspotConfig?: DecorationHotspotConfig | null;
  collidable?: boolean;
  scale: number;
  alignX: number;
  alignZ: number;
  rotationYDeg: number;
}

export interface ResolvedDecorationPlacement {
  id: string;
  exhibitionId?: string;
  galleryId?: string;
  source?: 'gallery' | 'exhibition';
  decorationId: string;
  position: Vector3;
  rotation: Vector3;
  surfaceNormal?: Vector3 | null;
  scaleOverride: number;
  hotspotOverride?: DecorationHotspotConfig | null;
  decoration: DecorationSpec;
}

export interface GallerySpec {
  id: string;
  name: string;
  slug: string;
  modelType: 'procedural' | 'gltf';
  proceduralConfig: ProceduralGalleryConfig | null;
  modelAssetUrl: string | null;
  modelMetadata: GalleryModelMetadata;
}

export interface AmbientAudioTrackSpec {
  assetId: string;
  title: string;
  url: string;
}

export interface ExhibitionCommerceContext {
  commerceMode?: ExhibitionCommerceMode;
  hidePrices?: boolean;
  allowGeneralInquiries?: boolean;
  purchaseTermsOverride?: PurchaseTermsConfig | null;
  defaultPurchaseTerms?: PurchaseTermsConfig | null;
  termsUrl?: string | null;
  withdrawalPolicyUrl?: string | null;
  utmSource?: string;
  utmMedium?: string;
  exhibitionSlug?: string;
  stripeEnabled?: boolean;
  defaultShippingCents?: number;
}

export interface ExhibitionPayload {
  exhibition: {
    id: string;
    slug: string;
    title: string;
    subtitle: string;
    description: string;
    startsAt: string | null;
    endsAt: string | null;
    visibility?: 'public' | 'unlisted' | 'password';
    posterUrl: string | null;
    commerceMode?: ExhibitionCommerceMode;
    hidePrices?: boolean;
    allowGeneralInquiries?: boolean;
    purchaseTermsOverride?: PurchaseTermsConfig | null;
    defaultPurchaseTerms?: PurchaseTermsConfig | null;
    termsUrl?: string | null;
    withdrawalPolicyUrl?: string | null;
    utmSource?: string;
    utmMedium?: string;
    stripeEnabled?: boolean;
    defaultShippingCents?: number;
    themeConfig: ExhibitionThemeConfig;
    sceneConfig: ExhibitionSceneConfig;
    seoConfig?: ExhibitionSeoConfig | null;
    ambientAudioTracks?: AmbientAudioTrackSpec[];
  };
  galleristSeo?: {
    title: string;
    titleTemplate: string | null;
    indexingEnabled: boolean;
    ogImageUrl: string | null;
  } | null;
  gallery: GallerySpec;
  placements: ResolvedPlacement[];
  galleryDecorations?: DecorationSpec[];
  decorationPlacements?: ResolvedDecorationPlacement[];
}
