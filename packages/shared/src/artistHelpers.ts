import { stripHtmlTags } from './html.js';

export interface UploadQualityDiagnostics {
  widthPx: number;
  heightPx: number;
  widthCm?: number;
  heightCm?: number;
  effectiveDpi?: number;
  imageAspectRatio: number;
  physicalAspectRatio?: number;
  aspectRatioDiffPercent?: number;
  warnings: Array<'low_resolution' | 'aspect_ratio_mismatch'>;
}

/**
 * Evaluates uploaded artwork image dimensions against physical dimensions (in cm)
 * to warn artists early about low resolution for 3D textures or aspect ratio mismatches.
 */
export function evaluateArtworkUploadQuality(params: {
  widthPx: number;
  heightPx: number;
  widthCm?: number | null;
  heightCm?: number | null;
}): UploadQualityDiagnostics {
  const { widthPx, heightPx, widthCm, heightCm } = params;
  const imageAspectRatio = heightPx > 0 ? widthPx / heightPx : 1;
  const warnings: Array<'low_resolution' | 'aspect_ratio_mismatch'> = [];

  let effectiveDpi: number | undefined;
  let physicalAspectRatio: number | undefined;
  let aspectRatioDiffPercent: number | undefined;

  if (widthCm && heightCm && widthCm > 0 && heightCm > 0) {
    const widthInches = widthCm / 2.54;
    const heightInches = heightCm / 2.54;
    const dpiX = widthPx / widthInches;
    const dpiY = heightPx / heightInches;
    effectiveDpi = Math.round(Math.min(dpiX, dpiY));

    // For 3D gallery rendering, < 35 DPI on physical size or < 800px on the longer side looks blurry
    if (effectiveDpi < 35 || Math.max(widthPx, heightPx) < 800) {
      warnings.push('low_resolution');
    }

    physicalAspectRatio = widthCm / heightCm;
    const diff = Math.abs(imageAspectRatio - physicalAspectRatio) / Math.max(imageAspectRatio, physicalAspectRatio);
    aspectRatioDiffPercent = Math.round(diff * 100);
    if (aspectRatioDiffPercent >= 12) {
      warnings.push('aspect_ratio_mismatch');
    }
  } else if (Math.max(widthPx, heightPx) < 800) {
    warnings.push('low_resolution');
  }

  return {
    widthPx,
    heightPx,
    ...(widthCm ? { widthCm } : {}),
    ...(heightCm ? { heightCm } : {}),
    ...(effectiveDpi !== undefined ? { effectiveDpi } : {}),
    imageAspectRatio: Number(imageAspectRatio.toFixed(3)),
    ...(physicalAspectRatio !== undefined ? { physicalAspectRatio: Number(physicalAspectRatio.toFixed(3)) } : {}),
    ...(aspectRatioDiffPercent !== undefined ? { aspectRatioDiffPercent } : {}),
    warnings,
  };
}

export interface ProfileCompletenessItem {
  key: 'avatar' | 'shortBio' | 'bio' | 'links' | 'artwork';
  completed: boolean;
}

export interface ProfileCompletenessResult {
  percent: number;
  completedCount: number;
  totalCount: number;
  items: ProfileCompletenessItem[];
}

export function computeArtistProfileCompleteness(input: {
  avatarAssetId?: string | null;
  shortBio?: string | null;
  bio?: string | null;
  website?: string | null;
  externalLinks?: ReadonlyArray<{ label: string; url: string }> | null;
  socialLinks?: Record<string, string> | null;
  artworkCount: number;
}): ProfileCompletenessResult {
  const hasLinks =
    Boolean(input.website && input.website.trim().length > 0) ||
    Boolean(input.externalLinks && input.externalLinks.length > 0) ||
    Boolean(input.socialLinks && Object.values(input.socialLinks).some((v) => v && v.trim().length > 0));

  const shortBioText = stripHtmlTags(input.shortBio ?? '');
  const bioText = stripHtmlTags(input.bio ?? '');

  const items: ProfileCompletenessItem[] = [
    { key: 'avatar', completed: Boolean(input.avatarAssetId) },
    { key: 'shortBio', completed: shortBioText.length >= 10 },
    { key: 'bio', completed: bioText.length >= 30 },
    { key: 'links', completed: hasLinks },
    { key: 'artwork', completed: input.artworkCount > 0 },
  ];

  const completedCount = items.filter((item) => item.completed).length;
  const totalCount = items.length;
  const percent = Math.round((completedCount / totalCount) * 100);

  return {
    percent,
    completedCount,
    totalCount,
    items,
  };
}
