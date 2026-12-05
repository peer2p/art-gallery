import path from 'node:path';
import { eq, isNotNull } from 'drizzle-orm';
import {
  createEmptyInstanceTransferCounts,
  INSTANCE_EXPORT_FORMAT_VERSION,
  instanceExportManifestSchema,
  type AssetVariants,
  type CommerceSettings,
  type InstanceExportManifest,
  type InstanceImportResponse,
  type InstanceInspectResponse,
  type InstanceTransferCounts,
} from '@art-gallery/shared';
import type { Database } from './db/index.js';
import {
  analyticsEvents,
  artists,
  artworkLikes,
  artworks,
  assets,
  decorations,
  emailTemplates,
  exhibitionArtistCalls,
  exhibitionCallSubmissions,
  exhibitionDecorationPlacements,
  exhibitionPlacements,
  exhibitions,
  frames,
  gallerists,
  galleries,
  galleryDecorationPlacements,
  guestbookEntries,
  inquiries,
  instanceSettings,
  newsletterSubscribers,
  pedestals,
  sales,
  users,
} from './db/schema.js';
import type { StorageService } from './storage.js';
import { createZipArchive, readZipArchive, ZipArchiveError, type ZipEntryInput } from './zipArchive.js';

const MANIFEST_ENTRY = 'manifest.json';
const DATA_ENTRY = 'data.json';
const FILES_PREFIX = 'files/';

export class InstanceTransferError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'InstanceTransferError';
    this.statusCode = statusCode;
  }
}

export interface ExportInstanceOptions {
  includeOperational?: boolean;
  sourcePublicUrl?: string;
}

export interface ExportInstanceResult {
  buffer: Buffer;
  filename: string;
  manifest: InstanceExportManifest;
}

export interface ImportInstanceOptions {
  importOperational?: boolean;
}

interface SerializedInstanceData {
  assets: Array<Record<string, unknown>>;
  gallerists: Array<Record<string, unknown>>;
  galleries: Array<Record<string, unknown>>;
  artists: Array<Record<string, unknown>>;
  frames: Array<Record<string, unknown>>;
  pedestals: Array<Record<string, unknown>>;
  decorations: Array<Record<string, unknown>>;
  artworks: Array<Record<string, unknown>>;
  exhibitions: Array<Record<string, unknown>>;
  exhibitionPlacements: Array<Record<string, unknown>>;
  exhibitionDecorationPlacements: Array<Record<string, unknown>>;
  galleryDecorationPlacements: Array<Record<string, unknown>>;
  emailTemplates: Array<Record<string, unknown>>;
  instanceSettings: Array<Record<string, unknown>>;
  operational?: {
    guestbookEntries: Array<Record<string, unknown>>;
    artworkLikes: Array<Record<string, unknown>>;
    inquiries: Array<Record<string, unknown>>;
    newsletterSubscribers: Array<Record<string, unknown>>;
    exhibitionArtistCalls: Array<Record<string, unknown>>;
    exhibitionCallSubmissions: Array<Record<string, unknown>>;
    sales: Array<Record<string, unknown>>;
    analyticsEvents: Array<Record<string, unknown>>;
  };
}

function sanitizeCommerceForExport(commerce: CommerceSettings | null | undefined): Partial<CommerceSettings> | null {
  if (!commerce) return null;
  const {
    webhookSecret: _webhookSecret,
    stripeSecretKey: _stripeSecretKey,
    stripeWebhookSecret: _stripeWebhookSecret,
    stripeEnabled: _stripeEnabled,
    outboundWebhookUrls: _outboundWebhookUrls,
    ...safeFields
  } = commerce;
  return safeFields;
}

function mergeCommerceOnImport(
  imported: Partial<CommerceSettings> | null | undefined,
  existing: CommerceSettings | null | undefined,
): CommerceSettings | null {
  if (!imported && !existing) return null;
  const safeImported = sanitizeCommerceForExport(imported as CommerceSettings | null | undefined) ?? {};
  return {
    defaultCurrency: safeImported.defaultCurrency ?? existing?.defaultCurrency ?? 'EUR',
    defaultTaxRateBps: safeImported.defaultTaxRateBps ?? existing?.defaultTaxRateBps ?? 700,
    defaultCommissionBps: safeImported.defaultCommissionBps ?? existing?.defaultCommissionBps ?? 3000,
    defaultCommissionBase: safeImported.defaultCommissionBase ?? existing?.defaultCommissionBase ?? 'net_after_tax',
    termsUrl: safeImported.termsUrl !== undefined ? safeImported.termsUrl : (existing?.termsUrl ?? null),
    withdrawalPolicyUrl:
      safeImported.withdrawalPolicyUrl !== undefined
        ? safeImported.withdrawalPolicyUrl
        : (existing?.withdrawalPolicyUrl ?? null),
    defaultPurchaseTerms: safeImported.defaultPurchaseTerms ?? existing?.defaultPurchaseTerms ?? {
      termsDe: '',
      termsEn: '',
      shippingNoteDe: '',
      shippingNoteEn: '',
      pickupInfoDe: '',
      pickupInfoEn: '',
    },
    utmSource: safeImported.utmSource ?? existing?.utmSource ?? 'art-gallery',
    utmMedium: safeImported.utmMedium ?? existing?.utmMedium ?? '3d-exhibition',
    defaultShippingCents: safeImported.defaultShippingCents ?? existing?.defaultShippingCents ?? 0,
    reservationMinutes: safeImported.reservationMinutes ?? existing?.reservationMinutes ?? 20,
    // Always preserve target instance's operational webhook & Stripe secrets
    outboundWebhookUrls: existing?.outboundWebhookUrls ?? [],
    webhookSecret: existing?.webhookSecret ?? '',
    stripeEnabled: existing?.stripeEnabled ?? false,
    stripeSecretKey: existing?.stripeSecretKey ?? '',
    stripeWebhookSecret: existing?.stripeWebhookSecret ?? '',
  };
}

function collectReferencedStorageKeys(assetRows: Array<{ storageKey: string; variants?: AssetVariants | null }>): string[] {
  const keys = new Set<string>();
  for (const row of assetRows) {
    if (typeof row.storageKey === 'string' && row.storageKey.trim()) {
      keys.add(row.storageKey.trim());
    }
    const variants = row.variants;
    if (variants && typeof variants === 'object') {
      for (const variantKey of ['thumb', 'web', 'texture2k'] as const) {
        const value = variants[variantKey];
        if (typeof value === 'string' && value.trim()) {
          keys.add(value.trim());
        }
      }
    }
  }
  return Array.from(keys).sort();
}

function reviveDates<T extends Record<string, unknown>>(rows: T[], dateFields: readonly string[]): T[] {
  return rows.map((row) => {
    const next: Record<string, unknown> = { ...row };
    for (const field of dateFields) {
      const value = next[field];
      if (value === null || value === undefined) continue;
      if (value instanceof Date) continue;
      if (typeof value === 'string' || typeof value === 'number') {
        const parsed = new Date(value);
        if (!Number.isNaN(parsed.getTime())) {
          next[field] = parsed;
        }
      }
    }
    return next as T;
  });
}

async function insertInChunks(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tx: any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  table: any,
  rows: Array<Record<string, unknown>>,
  chunkSize = 200,
): Promise<void> {
  if (rows.length === 0) return;
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    await tx.insert(table).values(chunk);
  }
}

function formatExportFilename(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = [
    now.getUTCFullYear(),
    pad(now.getUTCMonth() + 1),
    pad(now.getUTCDate()),
  ].join('-') + '-' + [pad(now.getUTCHours()), pad(now.getUTCMinutes()), pad(now.getUTCSeconds())].join('');
  return `art-gallery-instance-${stamp}.zip`;
}

export async function exportInstanceArchive(
  db: Database,
  storage: StorageService,
  options: ExportInstanceOptions = {},
): Promise<ExportInstanceResult> {
  const includeOperational = Boolean(options.includeOperational);
  const now = new Date();

  const [
    assetRows,
    galleristRows,
    galleryRows,
    artistRows,
    frameRows,
    pedestalRows,
    decorationRows,
    artworkRows,
    exhibitionRows,
    placementRows,
    exhibitionDecorationRows,
    galleryDecorationRows,
    emailTemplateRows,
    settingsRows,
  ] = await Promise.all([
    db.select().from(assets),
    db.select().from(gallerists),
    db.select().from(galleries),
    db.select().from(artists),
    db.select().from(frames),
    db.select().from(pedestals),
    db.select().from(decorations),
    db.select().from(artworks),
    db.select().from(exhibitions),
    db.select().from(exhibitionPlacements),
    db.select().from(exhibitionDecorationPlacements),
    db.select().from(galleryDecorationPlacements),
    db.select().from(emailTemplates),
    db.select().from(instanceSettings),
  ]);

  const sanitizedEmailTemplates = emailTemplateRows.map((row) => ({
    ...row,
    updatedByUserId: null,
  }));

  const sanitizedInstanceSettings = settingsRows.map((row) => ({
    id: row.id,
    galleryTitle: row.galleryTitle,
    defaultLocale: row.defaultLocale,
    imprintUrl: row.imprintUrl,
    privacyPolicyUrl: row.privacyPolicyUrl,
    defaultThemeConfig: row.defaultThemeConfig,
    commerceSettings: sanitizeCommerceForExport(row.commerceSettings),
    updatedAt: row.updatedAt,
  }));

  const counts: InstanceTransferCounts = {
    ...createEmptyInstanceTransferCounts(),
    assets: assetRows.length,
    gallerists: galleristRows.length,
    galleries: galleryRows.length,
    artists: artistRows.length,
    frames: frameRows.length,
    pedestals: pedestalRows.length,
    decorations: decorationRows.length,
    artworks: artworkRows.length,
    exhibitions: exhibitionRows.length,
    exhibitionPlacements: placementRows.length,
    exhibitionDecorationPlacements: exhibitionDecorationRows.length,
    galleryDecorationPlacements: galleryDecorationRows.length,
    emailTemplates: sanitizedEmailTemplates.length,
    instanceSettings: sanitizedInstanceSettings.length,
  };

  const dataPayload: SerializedInstanceData = {
    assets: assetRows,
    gallerists: galleristRows,
    galleries: galleryRows,
    artists: artistRows,
    frames: frameRows,
    pedestals: pedestalRows,
    decorations: decorationRows,
    artworks: artworkRows,
    exhibitions: exhibitionRows,
    exhibitionPlacements: placementRows,
    exhibitionDecorationPlacements: exhibitionDecorationRows,
    galleryDecorationPlacements: galleryDecorationRows,
    emailTemplates: sanitizedEmailTemplates,
    instanceSettings: sanitizedInstanceSettings,
  };

  if (includeOperational) {
    const [
      guestbookRows,
      likeRows,
      inquiryRows,
      subscriberRows,
      callRows,
      submissionRows,
      saleRows,
      analyticsRows,
    ] = await Promise.all([
      db.select().from(guestbookEntries),
      db.select().from(artworkLikes),
      db.select().from(inquiries),
      db.select().from(newsletterSubscribers),
      db.select().from(exhibitionArtistCalls),
      db.select().from(exhibitionCallSubmissions),
      db.select().from(sales),
      db.select().from(analyticsEvents),
    ]);

    const sanitizedInquiries = inquiryRows.map((row) => ({
      ...row,
      assignedUserId: null,
    }));

    dataPayload.operational = {
      guestbookEntries: guestbookRows,
      artworkLikes: likeRows,
      inquiries: sanitizedInquiries,
      newsletterSubscribers: subscriberRows,
      exhibitionArtistCalls: callRows,
      exhibitionCallSubmissions: submissionRows,
      sales: saleRows,
      analyticsEvents: analyticsRows,
    };

    counts.guestbookEntries = guestbookRows.length;
    counts.artworkLikes = likeRows.length;
    counts.inquiries = sanitizedInquiries.length;
    counts.newsletterSubscribers = subscriberRows.length;
    counts.exhibitionArtistCalls = callRows.length;
    counts.exhibitionCallSubmissions = submissionRows.length;
    counts.sales = saleRows.length;
    counts.analyticsEvents = analyticsRows.length;
  }

  const referencedKeys = collectReferencedStorageKeys(assetRows);
  const fileEntries: ZipEntryInput[] = [];
  const missingFiles: string[] = [];

  for (const key of referencedKeys) {
    const fileBuf = await storage.get(key);
    if (!fileBuf) {
      missingFiles.push(key);
      continue;
    }
    fileEntries.push({
      name: `${FILES_PREFIX}${key.replace(/^\/+/, '')}`,
      data: fileBuf,
      compress: false,
    });
  }

  const manifest: InstanceExportManifest = {
    formatVersion: INSTANCE_EXPORT_FORMAT_VERSION,
    app: 'art-gallery',
    exportedAt: now.toISOString(),
    sourcePublicUrl: options.sourcePublicUrl ?? '',
    includeOperational,
    counts,
    fileCount: fileEntries.length,
    missingFiles,
  };

  const zipEntries: ZipEntryInput[] = [
    {
      name: MANIFEST_ENTRY,
      data: Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'),
      compress: true,
    },
    {
      name: DATA_ENTRY,
      data: Buffer.from(JSON.stringify(dataPayload), 'utf8'),
      compress: true,
    },
    ...fileEntries,
  ];

  const buffer = createZipArchive(zipEntries, now);
  return {
    buffer,
    filename: formatExportFilename(now),
    manifest,
  };
}

interface ParsedArchive {
  manifest: InstanceExportManifest;
  data: SerializedInstanceData;
  files: Map<string, Buffer>;
  missingAssetFiles: string[];
  warnings: string[];
}

function parseInstanceArchive(zipBuffer: Buffer): ParsedArchive {
  let entries: Map<string, Buffer>;
  try {
    entries = readZipArchive(zipBuffer);
  } catch (err) {
    if (err instanceof ZipArchiveError) {
      throw new InstanceTransferError(err.message, 400);
    }
    throw new InstanceTransferError('Failed to read ZIP archive', 400);
  }

  const manifestBuf = entries.get(MANIFEST_ENTRY);
  if (!manifestBuf) {
    throw new InstanceTransferError('Archive is missing manifest.json', 400);
  }

  let manifestJson: unknown;
  try {
    manifestJson = JSON.parse(manifestBuf.toString('utf8'));
  } catch {
    throw new InstanceTransferError('Archive manifest.json is not valid JSON', 400);
  }

  const parsedManifest = instanceExportManifestSchema.safeParse(manifestJson);
  if (!parsedManifest.success) {
    throw new InstanceTransferError(
      `Invalid or unsupported archive manifest: ${parsedManifest.error.issues[0]?.message ?? 'schema mismatch'}`,
      400,
    );
  }

  const dataBuf = entries.get(DATA_ENTRY);
  if (!dataBuf) {
    throw new InstanceTransferError('Archive is missing data.json', 400);
  }

  let rawData: unknown;
  try {
    rawData = JSON.parse(dataBuf.toString('utf8'));
  } catch {
    throw new InstanceTransferError('Archive data.json is not valid JSON', 400);
  }

  if (!rawData || typeof rawData !== 'object') {
    throw new InstanceTransferError('Archive data.json must contain an object', 400);
  }

  const data = rawData as Partial<SerializedInstanceData>;
  const requiredArrays: Array<keyof Omit<SerializedInstanceData, 'operational'>> = [
    'assets',
    'gallerists',
    'galleries',
    'artists',
    'frames',
    'pedestals',
    'decorations',
    'artworks',
    'exhibitions',
    'exhibitionPlacements',
    'exhibitionDecorationPlacements',
    'galleryDecorationPlacements',
    'emailTemplates',
    'instanceSettings',
  ];

  for (const key of requiredArrays) {
    if (!Array.isArray(data[key])) {
      throw new InstanceTransferError(`Archive data.json is missing array "${key}"`, 400);
    }
  }

  const files = new Map<string, Buffer>();
  for (const [entryName, entryData] of entries.entries()) {
    if (entryName.startsWith(FILES_PREFIX) && entryName.length > FILES_PREFIX.length) {
      files.set(entryName.slice(FILES_PREFIX.length), entryData);
    }
  }

  const referencedKeys = collectReferencedStorageKeys(
    data.assets as Array<{ storageKey: string; variants?: AssetVariants | null }>,
  );
  const missingAssetFiles = referencedKeys.filter((key) => !files.has(key));
  const warnings: string[] = [];
  if (missingAssetFiles.length > 0) {
    warnings.push(`${missingAssetFiles.length} referenced asset file(s) are missing from the archive.`);
  }

  return {
    manifest: parsedManifest.data,
    data: data as SerializedInstanceData,
    files,
    missingAssetFiles,
    warnings,
  };
}

export function inspectInstanceArchive(zipBuffer: Buffer): InstanceInspectResponse {
  const parsed = parseInstanceArchive(zipBuffer);
  return {
    manifest: parsed.manifest,
    archiveFileCount: parsed.files.size,
    missingAssetFiles: parsed.missingAssetFiles,
    warnings: parsed.warnings,
  };
}

export async function importInstanceArchive(
  db: Database,
  storage: StorageService,
  zipBuffer: Buffer,
  options: ImportInstanceOptions = {},
): Promise<InstanceImportResponse> {
  const parsed = parseInstanceArchive(zipBuffer);
  const { data, files, missingAssetFiles, warnings } = parsed;

  const shouldImportOperational =
    options.importOperational !== undefined
      ? Boolean(options.importOperational && data.operational)
      : Boolean(parsed.manifest.includeOperational && data.operational);

  // 1. Restore binary files to StorageService first so DB remains untouched if storage fails
  const keyRemap = new Map<string, string>();
  let filesRestored = 0;
  for (const [originalKey, fileBuffer] of files.entries()) {
    const filename = path.basename(originalKey) || 'file.bin';
    const stored = await storage.put(filename, fileBuffer);
    keyRemap.set(originalKey, stored.storageKey);
    filesRestored += 1;
  }

  // Remap asset storageKey and variants in case the target StorageService normalized keys differently
  const preparedAssets = reviveDates(data.assets, ['createdAt']).map((row) => {
    const next = { ...row };
    if (typeof next.storageKey === 'string' && keyRemap.has(next.storageKey)) {
      next.storageKey = keyRemap.get(next.storageKey);
    }
    if (next.variants && typeof next.variants === 'object') {
      const variants = { ...(next.variants as AssetVariants) };
      for (const variantKey of ['thumb', 'web', 'texture2k'] as const) {
        const val = variants[variantKey];
        if (typeof val === 'string' && keyRemap.has(val)) {
          variants[variantKey] = keyRemap.get(val);
        }
      }
      next.variants = variants;
    }
    return next;
  });

  const preparedGallerists = reviveDates(data.gallerists, ['createdAt', 'updatedAt']);
  const preparedGalleries = reviveDates(data.galleries, ['createdAt', 'updatedAt']);
  const preparedArtists = reviveDates(data.artists, ['createdAt', 'updatedAt']);
  const preparedFrames = reviveDates(data.frames, ['createdAt', 'updatedAt']);
  const preparedPedestals = reviveDates(data.pedestals, ['createdAt', 'updatedAt']);
  const preparedDecorations = reviveDates(data.decorations, ['createdAt', 'updatedAt']);
  const preparedArtworks = reviveDates(data.artworks, ['softReservedUntil', 'createdAt', 'updatedAt']);
  const preparedExhibitions = reviveDates(data.exhibitions, ['startsAt', 'endsAt', 'createdAt', 'updatedAt']);
  const preparedGalleryDeco = reviveDates(data.galleryDecorationPlacements, ['createdAt', 'updatedAt']);
  const preparedPlacements = reviveDates(data.exhibitionPlacements, ['createdAt', 'updatedAt']);
  const preparedExhibitionDeco = reviveDates(data.exhibitionDecorationPlacements, ['createdAt', 'updatedAt']);
  const preparedEmailTemplates = reviveDates(data.emailTemplates, ['updatedAt']).map((row) => ({
    ...row,
    updatedByUserId: null,
  }));

  const importedArtistIds = new Set(
    preparedArtists.map((a) => String(a.id ?? '')).filter(Boolean),
  );

  // 2. Atomically replace instance content inside a single database transaction
  await db.transaction(async (tx) => {
    // Preserve existing user -> artist links where the artist UUID still exists in the imported dataset
    const existingLinkedUsers = await tx
      .select({ id: users.id, artistId: users.artistId })
      .from(users)
      .where(isNotNull(users.artistId));

    // Delete in reverse foreign-key dependency order (children first, parents last).
    // Never delete users, sessions, oauthAccounts, authTokens, or emailLogs.
    await tx.delete(analyticsEvents);
    await tx.delete(sales);
    await tx.delete(exhibitionCallSubmissions);
    await tx.delete(exhibitionArtistCalls);
    await tx.delete(newsletterSubscribers);
    await tx.delete(inquiries);
    await tx.delete(artworkLikes);
    await tx.delete(guestbookEntries);
    await tx.delete(exhibitionDecorationPlacements);
    await tx.delete(exhibitionPlacements);
    await tx.delete(galleryDecorationPlacements);
    await tx.delete(exhibitions);
    await tx.delete(artworks);
    await tx.delete(decorations);
    await tx.delete(pedestals);
    await tx.delete(frames);
    await tx.delete(artists);
    await tx.delete(galleries);
    await tx.delete(gallerists);
    await tx.delete(assets);
    await tx.delete(emailTemplates);

    // Insert in topological dependency order (parents first, children last)
    await insertInChunks(tx, assets, preparedAssets);
    await insertInChunks(tx, gallerists, preparedGallerists);
    await insertInChunks(tx, galleries, preparedGalleries);
    await insertInChunks(tx, artists, preparedArtists);
    await insertInChunks(tx, frames, preparedFrames);
    await insertInChunks(tx, pedestals, preparedPedestals);
    await insertInChunks(tx, decorations, preparedDecorations);
    await insertInChunks(tx, artworks, preparedArtworks);
    await insertInChunks(tx, exhibitions, preparedExhibitions);
    await insertInChunks(tx, galleryDecorationPlacements, preparedGalleryDeco);
    await insertInChunks(tx, exhibitionPlacements, preparedPlacements);
    await insertInChunks(tx, exhibitionDecorationPlacements, preparedExhibitionDeco);
    await insertInChunks(tx, emailTemplates, preparedEmailTemplates);

    // Re-link any existing artist-role users whose artistId is present in the imported artists
    for (const linked of existingLinkedUsers) {
      if (linked.artistId && importedArtistIds.has(linked.artistId)) {
        await tx
          .update(users)
          .set({ artistId: linked.artistId })
          .where(eq(users.id, linked.id));
      }
    }

    // Merge non-secret instanceSettings while preserving target SMTP, OAuth, AI, and Stripe/webhook secrets
    const importedSettingsRow = data.instanceSettings[0];
    if (importedSettingsRow) {
      const [existingSettings] = await tx
        .select()
        .from(instanceSettings)
        .where(eq(instanceSettings.id, 1))
        .limit(1);

      const mergedCommerce = mergeCommerceOnImport(
        importedSettingsRow.commerceSettings as Partial<CommerceSettings> | null | undefined,
        existingSettings?.commerceSettings ?? null,
      );

      const nextValues = {
        galleryTitle:
          typeof importedSettingsRow.galleryTitle === 'string'
            ? importedSettingsRow.galleryTitle
            : (existingSettings?.galleryTitle ?? '3D Art Gallery'),
        defaultLocale:
          typeof importedSettingsRow.defaultLocale === 'string'
            ? importedSettingsRow.defaultLocale
            : (existingSettings?.defaultLocale ?? 'de'),
        imprintUrl:
          importedSettingsRow.imprintUrl !== undefined
            ? (importedSettingsRow.imprintUrl as string | null)
            : (existingSettings?.imprintUrl ?? null),
        privacyPolicyUrl:
          importedSettingsRow.privacyPolicyUrl !== undefined
            ? (importedSettingsRow.privacyPolicyUrl as string | null)
            : (existingSettings?.privacyPolicyUrl ?? null),
        defaultThemeConfig:
          importedSettingsRow.defaultThemeConfig !== undefined
            ? (importedSettingsRow.defaultThemeConfig as typeof instanceSettings.$inferInsert.defaultThemeConfig)
            : (existingSettings?.defaultThemeConfig ?? null),
        commerceSettings: mergedCommerce,
        updatedAt: new Date(),
      };

      if (existingSettings) {
        await tx.update(instanceSettings).set(nextValues).where(eq(instanceSettings.id, 1));
      } else {
        await tx.insert(instanceSettings).values({
          id: 1,
          ...nextValues,
        });
      }
    }

    // Optional operational & visitor data
    if (shouldImportOperational && data.operational) {
      const op = data.operational;
      if (Array.isArray(op.guestbookEntries)) {
        await insertInChunks(tx, guestbookEntries, reviveDates(op.guestbookEntries, ['createdAt']));
      }
      if (Array.isArray(op.artworkLikes)) {
        await insertInChunks(tx, artworkLikes, reviveDates(op.artworkLikes, ['createdAt']));
      }
      if (Array.isArray(op.inquiries)) {
        const preparedInquiries = reviveDates(op.inquiries, ['reservedUntil', 'createdAt', 'updatedAt']).map(
          (row) => ({ ...row, assignedUserId: null }),
        );
        await insertInChunks(tx, inquiries, preparedInquiries);
      }
      if (Array.isArray(op.newsletterSubscribers)) {
        await insertInChunks(
          tx,
          newsletterSubscribers,
          reviveDates(op.newsletterSubscribers, ['confirmedAt', 'createdAt']),
        );
      }
      if (Array.isArray(op.exhibitionArtistCalls)) {
        await insertInChunks(
          tx,
          exhibitionArtistCalls,
          reviveDates(op.exhibitionArtistCalls, ['deadlineAt', 'termsAcceptedAt', 'invitedAt', 'createdAt']),
        );
      }
      if (Array.isArray(op.exhibitionCallSubmissions)) {
        await insertInChunks(
          tx,
          exhibitionCallSubmissions,
          reviveDates(op.exhibitionCallSubmissions, ['createdAt']),
        );
      }
      if (Array.isArray(op.sales)) {
        await insertInChunks(
          tx,
          sales,
          reviveDates(op.sales, ['artistPaidAt', 'soldAt', 'createdAt', 'updatedAt']),
        );
      }
      if (Array.isArray(op.analyticsEvents)) {
        await insertInChunks(tx, analyticsEvents, reviveDates(op.analyticsEvents, ['createdAt']));
      }
    }
  });

  const op = shouldImportOperational ? data.operational : undefined;
  const counts: InstanceTransferCounts = {
    ...createEmptyInstanceTransferCounts(),
    assets: preparedAssets.length,
    gallerists: preparedGallerists.length,
    galleries: preparedGalleries.length,
    artists: preparedArtists.length,
    frames: preparedFrames.length,
    pedestals: preparedPedestals.length,
    decorations: preparedDecorations.length,
    artworks: preparedArtworks.length,
    exhibitions: preparedExhibitions.length,
    exhibitionPlacements: preparedPlacements.length,
    exhibitionDecorationPlacements: preparedExhibitionDeco.length,
    galleryDecorationPlacements: preparedGalleryDeco.length,
    emailTemplates: preparedEmailTemplates.length,
    instanceSettings: data.instanceSettings.length > 0 ? 1 : 0,
    guestbookEntries: Array.isArray(op?.guestbookEntries) ? op.guestbookEntries.length : 0,
    artworkLikes: Array.isArray(op?.artworkLikes) ? op.artworkLikes.length : 0,
    inquiries: Array.isArray(op?.inquiries) ? op.inquiries.length : 0,
    newsletterSubscribers: Array.isArray(op?.newsletterSubscribers) ? op.newsletterSubscribers.length : 0,
    exhibitionArtistCalls: Array.isArray(op?.exhibitionArtistCalls) ? op.exhibitionArtistCalls.length : 0,
    exhibitionCallSubmissions: Array.isArray(op?.exhibitionCallSubmissions)
      ? op.exhibitionCallSubmissions.length
      : 0,
    sales: Array.isArray(op?.sales) ? op.sales.length : 0,
    analyticsEvents: Array.isArray(op?.analyticsEvents) ? op.analyticsEvents.length : 0,
  };

  return {
    imported: true,
    counts,
    filesRestored,
    missingFiles: missingAssetFiles,
    warnings,
  };
}
