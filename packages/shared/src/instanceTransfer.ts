import { z } from 'zod';

export const INSTANCE_EXPORT_FORMAT_VERSION = 1 as const;

export const instanceTransferCountsSchema = z.object({
  assets: z.number().int().nonnegative().default(0),
  gallerists: z.number().int().nonnegative().default(0),
  galleries: z.number().int().nonnegative().default(0),
  artists: z.number().int().nonnegative().default(0),
  frames: z.number().int().nonnegative().default(0),
  pedestals: z.number().int().nonnegative().default(0),
  decorations: z.number().int().nonnegative().default(0),
  artworks: z.number().int().nonnegative().default(0),
  exhibitions: z.number().int().nonnegative().default(0),
  exhibitionPlacements: z.number().int().nonnegative().default(0),
  exhibitionDecorationPlacements: z.number().int().nonnegative().default(0),
  galleryDecorationPlacements: z.number().int().nonnegative().default(0),
  emailTemplates: z.number().int().nonnegative().default(0),
  instanceSettings: z.number().int().nonnegative().default(0),
  guestbookEntries: z.number().int().nonnegative().default(0),
  artworkLikes: z.number().int().nonnegative().default(0),
  inquiries: z.number().int().nonnegative().default(0),
  newsletterSubscribers: z.number().int().nonnegative().default(0),
  exhibitionArtistCalls: z.number().int().nonnegative().default(0),
  exhibitionCallSubmissions: z.number().int().nonnegative().default(0),
  sales: z.number().int().nonnegative().default(0),
  analyticsEvents: z.number().int().nonnegative().default(0),
});

export type InstanceTransferCounts = z.infer<typeof instanceTransferCountsSchema>;

export const instanceExportManifestSchema = z.object({
  formatVersion: z.literal(INSTANCE_EXPORT_FORMAT_VERSION),
  app: z.literal('art-gallery'),
  exportedAt: z.string().min(1),
  sourcePublicUrl: z.string(),
  includeOperational: z.boolean(),
  counts: instanceTransferCountsSchema,
  fileCount: z.number().int().nonnegative(),
  missingFiles: z.array(z.string()).default([]),
});

export type InstanceExportManifest = z.infer<typeof instanceExportManifestSchema>;

export interface InstanceInspectResponse {
  manifest: InstanceExportManifest;
  archiveFileCount: number;
  missingAssetFiles: string[];
  warnings: string[];
}

export interface InstanceImportResponse {
  imported: true;
  counts: InstanceTransferCounts;
  filesRestored: number;
  missingFiles: string[];
  warnings: string[];
}

export function createEmptyInstanceTransferCounts(): InstanceTransferCounts {
  return {
    assets: 0,
    gallerists: 0,
    galleries: 0,
    artists: 0,
    frames: 0,
    pedestals: 0,
    decorations: 0,
    artworks: 0,
    exhibitions: 0,
    exhibitionPlacements: 0,
    exhibitionDecorationPlacements: 0,
    galleryDecorationPlacements: 0,
    emailTemplates: 0,
    instanceSettings: 0,
    guestbookEntries: 0,
    artworkLikes: 0,
    inquiries: 0,
    newsletterSubscribers: 0,
    exhibitionArtistCalls: 0,
    exhibitionCallSubmissions: 0,
    sales: 0,
    analyticsEvents: 0,
  };
}
