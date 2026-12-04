import crypto from 'node:crypto';
import { and, asc, count, desc, eq, inArray, like, notInArray, or, sql, type AnyColumn, type SQL } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  commerceSettingsSchema,
  createArtistSchema,
  createArtworkSchema,
  createDecorationPlacementSchema,
  updateDecorationPlacementSchema,
  createGalleryDecorationPlacementSchema,
  updateGalleryDecorationPlacementSchema,
  createDecorationSchema,
  createExhibitionSchema,
  createFrameSchema,
  createGalleristSchema,
  createGallerySchema,
  createPedestalSchema,
  createPlacementSchema,
  exhibitionThemeConfigSchema,
  sanitizeHtml,
  updateInquirySchema,
  updateTextureSchema,
  uuidSchema,
} from '@art-gallery/shared';
import { requireAdmin } from '../auth.js';
import type { AppConfig } from '../config.js';
import type { Database } from '../db/index.js';
import {
  artists,
  artworks,
  assets,
  decorations,
  exhibitionDecorationPlacements,
  exhibitionPlacements,
  exhibitions,
  frames,
  galleries,
  galleryDecorationPlacements,
  gallerists,
  inquiries,
  instanceSettings,
  newsletterSubscribers,
  pedestals,
} from '../db/schema.js';
import {
  buildColumnFilters,
  buildPaginatedResponse,
  combineWhereClauses,
  parseListQuery,
} from '../pagination.js';

const updateSettingsSchema = z.object({
  galleryTitle: z.string().min(1).max(200).optional(),
  defaultLocale: z.string().min(2).max(10).optional(),
  imprintUrl: z.string().url().nullable().optional(),
  privacyPolicyUrl: z.string().url().nullable().optional(),
  defaultThemeConfig: exhibitionThemeConfigSchema.nullable().optional(),
  webhookUrls: z.array(z.string().url()).optional(),
  commerceSettings: commerceSettingsSchema.nullable().optional(),
});

async function queryPaginated<TCol extends string, TRow = Record<string, unknown>>(
  db: Database,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  table: any,
  sortMap: Record<TCol, AnyColumn>,
  defaultSort: NoInfer<TCol>,
  rawQuery: unknown,
  transform?: (row: TRow) => unknown,
  whereClause?: SQL,
) {
  const allowed = Object.keys(sortMap) as TCol[];
  const parsed = parseListQuery(rawQuery, allowed, defaultSort);
  const sortColumn = sortMap[parsed.sortBy];
  const orderExpr = parsed.sortDir === 'asc' ? asc(sortColumn) : desc(sortColumn);

  const countQuery = db.select({ value: count() }).from(table);
  const [{ value: total }] = await (whereClause ? countQuery.where(whereClause) : countQuery);

  const rowsQuery = db.select().from(table);
  const rows = (await (whereClause ? rowsQuery.where(whereClause) : rowsQuery)
    .orderBy(orderExpr)
    .limit(parsed.limit)
    .offset(parsed.offset)) as TRow[];

  const mapped = transform ? rows.map(transform) : rows;
  return buildPaginatedResponse(mapped, Number(total ?? 0), parsed.limit, parsed.offset);
}

async function queryById<TRow = Record<string, unknown>>(
  db: Database,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  table: any,
  idColumn: AnyColumn,
  rawId: string,
  extraWhere?: SQL,
): Promise<TRow | null> {
  if (!uuidSchema.safeParse(rawId).success) return null;
  const whereExpr = extraWhere ? and(eq(idColumn, rawId), extraWhere) : eq(idColumn, rawId);
  const [row] = (await db.select().from(table).where(whereExpr).limit(1)) as TRow[];
  return row ?? null;
}

/**
 * Picks a unique URL slug given a base slug and the set of already taken slugs.
 * Appends `-2`, `-3`, ... while keeping the result within the 120-char schema limit.
 */
export function resolveUniqueSlug(baseSlug: string, existingSlugs: Iterable<string>): string {
  const taken = new Set(existingSlugs);
  if (!taken.has(baseSlug)) return baseSlug;

  let suffix = 2;
  while (suffix < 10000) {
    const suffixStr = `-${suffix}`;
    const trimmedBase = baseSlug.slice(0, Math.max(1, 120 - suffixStr.length)).replace(/-+$/, '');
    const candidate = `${trimmedBase}${suffixStr}`;
    if (!taken.has(candidate)) return candidate;
    suffix++;
  }
  return `${baseSlug.slice(0, 100)}-${crypto.randomBytes(4).toString('hex')}`;
}

export function registerAdminRoutes(app: FastifyInstance, db: Database, config: AppConfig): void {
  const preHandler = requireAdmin(config, db);

  // --- Galleries ---
  app.get('/api/admin/galleries', { preHandler }, async (request) => {
    const filterWhere = buildColumnFilters(request.query, {
      name: { type: 'text', column: galleries.name },
      slug: { type: 'text', column: galleries.slug },
      modelType: { type: 'enum', column: galleries.modelType, values: ['procedural', 'gltf'] },
    });
    return queryPaginated(
      db,
      galleries,
      {
        name: galleries.name,
        slug: galleries.slug,
        modelType: galleries.modelType,
        createdAt: galleries.createdAt,
      },
      'createdAt',
      request.query,
      undefined,
      filterWhere,
    );
  });

  app.get<{ Params: { id: string } }>('/api/admin/galleries/:id', { preHandler }, async (request, reply) => {
    const row = await queryById(db, galleries, galleries.id, request.params.id);
    if (!row) return reply.status(404).send({ error: 'Gallery not found' });
    return row;
  });

  app.post('/api/admin/galleries', { preHandler }, async (request, reply) => {
    const parsed = createGallerySchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
    const [created] = await db.insert(galleries).values(parsed.data).returning();
    return reply.status(201).send(created);
  });

  app.patch<{ Params: { id: string } }>('/api/admin/galleries/:id', { preHandler }, async (request, reply) => {
    const parsed = createGallerySchema.partial().safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
    const [updated] = await db
      .update(galleries)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(galleries.id, request.params.id))
      .returning();
    if (!updated) return reply.status(404).send({ error: 'Gallery not found' });
    return updated;
  });

  app.delete<{ Params: { id: string } }>('/api/admin/galleries/:id', { preHandler }, async (request, reply) => {
    const [deleted] = await db.delete(galleries).where(eq(galleries.id, request.params.id)).returning();
    if (!deleted) return reply.status(404).send({ error: 'Gallery not found' });
    return { deleted: true, id: deleted.id };
  });

  // --- Gallerist (Singleton Homepage Owner & Branding) ---
  app.get('/api/admin/gallerist', { preHandler }, async () => {
    let [row] = await db.select().from(gallerists).limit(1);
    if (!row) {
      const [created] = await db
        .insert(gallerists)
        .values({
          title: 'Art Gallery',
          subtitle: '',
          introHtml: '',
          imprintHtml: '',
          isActive: true,
          themeConfig: exhibitionThemeConfigSchema.parse({}),
        })
        .returning();
      row = created;
    }
    return {
      ...row,
      logoUrl: row.logoAssetId ? `/api/assets/${row.logoAssetId}/file` : null,
      seoOgImageUrl: row.seoConfig?.ogImageAssetId
        ? `/api/assets/${row.seoConfig.ogImageAssetId}/file`
        : null,
    };
  });

  app.put('/api/admin/gallerist', { preHandler }, async (request, reply) => {
    const parsed = createGalleristSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });

    const [existing] = await db.select().from(gallerists).limit(1);
    const [saved] = existing
      ? await db
          .update(gallerists)
          .set({ ...parsed.data, isActive: true, updatedAt: new Date() })
          .where(eq(gallerists.id, existing.id))
          .returning()
      : await db
          .insert(gallerists)
          .values({ ...parsed.data, isActive: true })
          .returning();

    return {
      ...saved,
      logoUrl: saved.logoAssetId ? `/api/assets/${saved.logoAssetId}/file` : null,
      seoOgImageUrl: saved.seoConfig?.ogImageAssetId
        ? `/api/assets/${saved.seoConfig.ogImageAssetId}/file`
        : null,
    };
  });

  // --- Artists ---
  app.get('/api/admin/artists', { preHandler }, async (request) => {
    const filterWhere = buildColumnFilters(request.query, {
      name: { type: 'text', column: artists.name },
      slug: { type: 'text', column: artists.slug },
      location: { type: 'text', column: artists.location },
    });
    return queryPaginated<
      'name' | 'slug' | 'location' | 'createdAt',
      typeof artists.$inferSelect
    >(
      db,
      artists,
      {
        name: artists.name,
        slug: artists.slug,
        location: artists.location,
        createdAt: artists.createdAt,
      },
      'createdAt',
      request.query,
      (row) => ({
        ...row,
        avatarUrl: row.avatarAssetId ? `/api/assets/${row.avatarAssetId}/file` : null,
      }),
      filterWhere,
    );
  });

  app.get<{ Params: { id: string } }>('/api/admin/artists/:id', { preHandler }, async (request, reply) => {
    const row = await queryById<typeof artists.$inferSelect>(db, artists, artists.id, request.params.id);
    if (!row) return reply.status(404).send({ error: 'Artist not found' });
    return {
      ...row,
      avatarUrl: row.avatarAssetId ? `/api/assets/${row.avatarAssetId}/file` : null,
    };
  });

  app.post('/api/admin/artists', { preHandler }, async (request, reply) => {
    const parsed = createArtistSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
    const data = {
      ...parsed.data,
      shortBio: sanitizeHtml(parsed.data.shortBio),
      bio: sanitizeHtml(parsed.data.bio),
    };
    const [created] = await db.insert(artists).values(data).returning();
    return reply.status(201).send({
      ...created,
      avatarUrl: created.avatarAssetId ? `/api/assets/${created.avatarAssetId}/file` : null,
    });
  });

  app.patch<{ Params: { id: string } }>('/api/admin/artists/:id', { preHandler }, async (request, reply) => {
    const parsed = createArtistSchema.partial().safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
    const data = {
      ...parsed.data,
      ...(parsed.data.shortBio !== undefined ? { shortBio: sanitizeHtml(parsed.data.shortBio) } : {}),
      ...(parsed.data.bio !== undefined ? { bio: sanitizeHtml(parsed.data.bio) } : {}),
    };
    const [updated] = await db
      .update(artists)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(artists.id, request.params.id))
      .returning();
    if (!updated) return reply.status(404).send({ error: 'Artist not found' });
    return {
      ...updated,
      avatarUrl: updated.avatarAssetId ? `/api/assets/${updated.avatarAssetId}/file` : null,
    };
  });

  app.delete<{ Params: { id: string } }>('/api/admin/artists/:id', { preHandler }, async (request, reply) => {
    const [deleted] = await db.delete(artists).where(eq(artists.id, request.params.id)).returning();
    if (!deleted) return reply.status(404).send({ error: 'Artist not found' });
    return { deleted: true, id: deleted.id };
  });

  // --- Frames (3D Frames) ---
  app.get('/api/admin/frames', { preHandler }, async (request) => {
    const filterWhere = buildColumnFilters(request.query, {
      name: { type: 'text', column: frames.name },
      profileShape: { type: 'enum', column: frames.profileShape, values: ['flat', 'beveled', 'shadow_gap', 'ornate'] },
      profileWidthCm: { type: 'number', column: frames.profileWidthCm },
      matboardWidthCm: { type: 'number', column: frames.matboardWidthCm },
    });
    return queryPaginated(
      db,
      frames,
      {
        name: frames.name,
        profileShape: frames.profileShape,
        profileWidthCm: frames.profileWidthCm,
        matboardWidthCm: frames.matboardWidthCm,
        createdAt: frames.createdAt,
      },
      'createdAt',
      request.query,
      undefined,
      filterWhere,
    );
  });

  app.get<{ Params: { id: string } }>('/api/admin/frames/:id', { preHandler }, async (request, reply) => {
    const row = await queryById(db, frames, frames.id, request.params.id);
    if (!row) return reply.status(404).send({ error: 'Frame not found' });
    return row;
  });

  app.post('/api/admin/frames', { preHandler }, async (request, reply) => {
    const parsed = createFrameSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
    const [created] = await db.insert(frames).values(parsed.data).returning();
    return reply.status(201).send(created);
  });

  app.patch<{ Params: { id: string } }>('/api/admin/frames/:id', { preHandler }, async (request, reply) => {
    const parsed = createFrameSchema.partial().safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
    const [updated] = await db
      .update(frames)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(frames.id, request.params.id))
      .returning();
    if (!updated) return reply.status(404).send({ error: 'Frame not found' });
    return updated;
  });

  app.delete<{ Params: { id: string } }>('/api/admin/frames/:id', { preHandler }, async (request, reply) => {
    const [deleted] = await db.delete(frames).where(eq(frames.id, request.params.id)).returning();
    if (!deleted) return reply.status(404).send({ error: 'Frame not found' });
    return { deleted: true, id: deleted.id };
  });

  // --- Pedestals (3D Plinths) ---
  app.get('/api/admin/pedestals', { preHandler }, async (request) => {
    const filterWhere = buildColumnFilters(request.query, {
      name: { type: 'text', column: pedestals.name },
      shape: { type: 'enum', column: pedestals.shape, values: ['box', 'cylinder'] },
      widthCm: { type: 'number', column: pedestals.widthCm },
      heightCm: { type: 'number', column: pedestals.heightCm },
    });
    return queryPaginated(
      db,
      pedestals,
      {
        name: pedestals.name,
        shape: pedestals.shape,
        widthCm: pedestals.widthCm,
        heightCm: pedestals.heightCm,
        createdAt: pedestals.createdAt,
      },
      'createdAt',
      request.query,
      undefined,
      filterWhere,
    );
  });

  app.get<{ Params: { id: string } }>('/api/admin/pedestals/:id', { preHandler }, async (request, reply) => {
    const row = await queryById(db, pedestals, pedestals.id, request.params.id);
    if (!row) return reply.status(404).send({ error: 'Pedestal not found' });
    return row;
  });

  app.post('/api/admin/pedestals', { preHandler }, async (request, reply) => {
    const parsed = createPedestalSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
    const [created] = await db.insert(pedestals).values(parsed.data).returning();
    return reply.status(201).send(created);
  });

  app.patch<{ Params: { id: string } }>('/api/admin/pedestals/:id', { preHandler }, async (request, reply) => {
    const parsed = createPedestalSchema.partial().safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
    const [updated] = await db
      .update(pedestals)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(pedestals.id, request.params.id))
      .returning();
    if (!updated) return reply.status(404).send({ error: 'Pedestal not found' });
    return updated;
  });

  app.delete<{ Params: { id: string } }>('/api/admin/pedestals/:id', { preHandler }, async (request, reply) => {
    const [deleted] = await db.delete(pedestals).where(eq(pedestals.id, request.params.id)).returning();
    if (!deleted) return reply.status(404).send({ error: 'Pedestal not found' });
    return { deleted: true, id: deleted.id };
  });

  // --- Decorations (GLB & Procedural Furniture/Props) ---
  app.get('/api/admin/decorations', { preHandler }, async (request) => {
    const filterWhere = buildColumnFilters(request.query, {
      name: { type: 'text', column: decorations.name },
      type: { type: 'enum', column: decorations.type, values: ['gltf', 'procedural', 'decal'] },
      scale: { type: 'number', column: decorations.scale },
      alignX: { type: 'number', column: decorations.alignX },
      alignZ: { type: 'number', column: decorations.alignZ },
    });
    return queryPaginated<
      'name' | 'type' | 'scale' | 'alignX' | 'alignZ' | 'createdAt',
      typeof decorations.$inferSelect
    >(
      db,
      decorations,
      {
        name: decorations.name,
        type: decorations.type,
        scale: decorations.scale,
        alignX: decorations.alignX,
        alignZ: decorations.alignZ,
        createdAt: decorations.createdAt,
      },
      'createdAt',
      request.query,
      (row) => ({
        ...row,
        modelAssetUrl: row.modelAssetId ? `/api/assets/${row.modelAssetId}/file` : null,
      }),
      filterWhere,
    );
  });

  app.get<{ Params: { id: string } }>('/api/admin/decorations/:id', { preHandler }, async (request, reply) => {
    const row = await queryById<typeof decorations.$inferSelect>(db, decorations, decorations.id, request.params.id);
    if (!row) return reply.status(404).send({ error: 'Decoration not found' });
    return {
      ...row,
      modelAssetUrl: row.modelAssetId ? `/api/assets/${row.modelAssetId}/file` : null,
    };
  });

  app.post('/api/admin/decorations', { preHandler }, async (request, reply) => {
    const parsed = createDecorationSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
    const [created] = await db.insert(decorations).values(parsed.data).returning();
    return reply.status(201).send({
      ...created,
      modelAssetUrl: created.modelAssetId ? `/api/assets/${created.modelAssetId}/file` : null,
    });
  });

  app.patch<{ Params: { id: string } }>('/api/admin/decorations/:id', { preHandler }, async (request, reply) => {
    const parsed = createDecorationSchema.partial().safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
    const [updated] = await db
      .update(decorations)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(decorations.id, request.params.id))
      .returning();
    if (!updated) return reply.status(404).send({ error: 'Decoration not found' });
    return {
      ...updated,
      modelAssetUrl: updated.modelAssetId ? `/api/assets/${updated.modelAssetId}/file` : null,
    };
  });

  app.delete<{ Params: { id: string } }>('/api/admin/decorations/:id', { preHandler }, async (request, reply) => {
    const [deleted] = await db.delete(decorations).where(eq(decorations.id, request.params.id)).returning();
    if (!deleted) return reply.status(404).send({ error: 'Decoration not found' });
    return { deleted: true, id: deleted.id };
  });

  // --- Global Texture Library (assets with kind = 'texture') ---
  app.get('/api/admin/textures', { preHandler }, async (request) => {
    const filterWhere = buildColumnFilters(request.query, {
      name: { type: 'text', column: assets.name },
      originalFilename: { type: 'text', column: assets.originalFilename },
      sizeBytes: { type: 'number', column: assets.sizeBytes, mode: 'kbGte' },
    });
    return queryPaginated<
      'name' | 'originalFilename' | 'sizeBytes' | 'createdAt',
      typeof assets.$inferSelect
    >(
      db,
      assets,
      {
        name: assets.name,
        originalFilename: assets.originalFilename,
        sizeBytes: assets.sizeBytes,
        createdAt: assets.createdAt,
      },
      'createdAt',
      request.query,
      (row) => ({
        ...row,
        url: `/api/assets/${row.id}/file`,
      }),
      combineWhereClauses(eq(assets.kind, 'texture'), filterWhere),
    );
  });

  app.get<{ Params: { id: string } }>('/api/admin/textures/:id', { preHandler }, async (request, reply) => {
    const row = await queryById<typeof assets.$inferSelect>(
      db,
      assets,
      assets.id,
      request.params.id,
      eq(assets.kind, 'texture'),
    );
    if (!row) return reply.status(404).send({ error: 'Texture not found' });
    return {
      ...row,
      url: `/api/assets/${row.id}/file`,
    };
  });

  app.patch<{ Params: { id: string } }>('/api/admin/textures/:id', { preHandler }, async (request, reply) => {
    const parsed = updateTextureSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
    const [updated] = await db
      .update(assets)
      .set({ name: parsed.data.name })
      .where(and(eq(assets.id, request.params.id), eq(assets.kind, 'texture')))
      .returning();
    if (!updated) return reply.status(404).send({ error: 'Texture not found' });
    return {
      ...updated,
      url: `/api/assets/${updated.id}/file`,
    };
  });

  app.delete<{ Params: { id: string } }>('/api/admin/textures/:id', { preHandler }, async (request, reply) => {
    const [deleted] = await db
      .delete(assets)
      .where(and(eq(assets.id, request.params.id), eq(assets.kind, 'texture')))
      .returning();
    if (!deleted) return reply.status(404).send({ error: 'Texture not found' });
    return { deleted: true, id: deleted.id };
  });

  // --- Artworks ---
  app.get('/api/admin/artworks', { preHandler }, async (request) => {
    const placementCounts = await db
      .select({
        artworkId: exhibitionPlacements.artworkId,
        count: count(),
      })
      .from(exhibitionPlacements)
      .groupBy(exhibitionPlacements.artworkId);

    const countByArtworkId = new Map(placementCounts.map((row) => [row.artworkId, Number(row.count ?? 0)]));

    const queryObj = (typeof request.query === 'object' && request.query !== null
      ? request.query
      : {}) as Record<string, unknown>;
    const rawArtistId = queryObj.artistId;
    const validArtistId = uuidSchema.safeParse(rawArtistId);
    const artistFilter = validArtistId.success ? eq(artworks.artistId, validArtistId.data) : undefined;

    const placedIds = Array.from(countByArtworkId.entries())
      .filter(([, cnt]) => cnt > 0)
      .map(([id]) => id);
    const rawPlaced = typeof queryObj.placed === 'string' ? queryObj.placed.trim() : '';
    let placedFilter: SQL | undefined;
    if (rawPlaced === 'placed') {
      placedFilter = placedIds.length > 0 ? inArray(artworks.id, placedIds) : sql`false`;
    } else if (rawPlaced === 'unplaced') {
      placedFilter = placedIds.length > 0 ? notInArray(artworks.id, placedIds) : undefined;
    }

    const colFilters = buildColumnFilters(request.query, {
      workNumber: { type: 'text', column: artworks.workNumber },
      title: { type: 'text', column: artworks.title },
      year: { type: 'text', column: artworks.year },
      kind: { type: 'enum', column: artworks.kind, values: ['painting', 'sculpture'] },
      medium: { type: 'text', column: artworks.medium },
      editionSize: { type: 'number', column: artworks.editionSize },
      widthCm: { type: 'number', column: artworks.widthCm },
      heightCm: { type: 'number', column: artworks.heightCm },
      saleStatus: { type: 'enum', column: artworks.saleStatus, values: ['for_sale', 'not_for_sale', 'reserved', 'sold'] },
    });

    return queryPaginated<
      'title' | 'workNumber' | 'year' | 'kind' | 'medium' | 'editionSize' | 'widthCm' | 'heightCm' | 'saleStatus' | 'createdAt',
      typeof artworks.$inferSelect
    >(
      db,
      artworks,
      {
        title: artworks.title,
        workNumber: artworks.workNumber,
        year: artworks.year,
        kind: artworks.kind,
        medium: artworks.medium,
        editionSize: artworks.editionSize,
        widthCm: artworks.widthCm,
        heightCm: artworks.heightCm,
        saleStatus: artworks.saleStatus,
        createdAt: artworks.createdAt,
      },
      'createdAt',
      request.query,
      (row) => {
        const placementCount = countByArtworkId.get(row.id) ?? 0;
        return {
          ...row,
          primaryAssetUrl: `/api/assets/${row.primaryAssetId}/file`,
          placementCount,
          isPlaced: placementCount > 0,
        };
      },
      combineWhereClauses(artistFilter, placedFilter, colFilters),
    );
  });

  app.get<{ Params: { id: string } }>('/api/admin/artworks/:id', { preHandler }, async (request, reply) => {
    const row = await queryById<typeof artworks.$inferSelect>(db, artworks, artworks.id, request.params.id);
    if (!row) return reply.status(404).send({ error: 'Artwork not found' });
    const [{ value: placementCountRaw }] = await db
      .select({ value: count() })
      .from(exhibitionPlacements)
      .where(eq(exhibitionPlacements.artworkId, row.id));
    const placementCount = Number(placementCountRaw ?? 0);
    return {
      ...row,
      primaryAssetUrl: `/api/assets/${row.primaryAssetId}/file`,
      placementCount,
      isPlaced: placementCount > 0,
    };
  });

  app.post('/api/admin/artworks', { preHandler }, async (request, reply) => {
    const parsed = createArtworkSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });

    const queryObj = (typeof request.query === 'object' && request.query !== null
      ? request.query
      : {}) as Record<string, unknown>;
    const ensureUniqueSlug =
      queryObj.ensureUniqueSlug === 'true' || queryObj.ensureUniqueSlug === '1' || queryObj.ensureUniqueSlug === true;

    let slug = parsed.data.slug;
    if (ensureUniqueSlug) {
      const existing = await db
        .select({ slug: artworks.slug })
        .from(artworks)
        .where(or(eq(artworks.slug, slug), like(artworks.slug, `${slug}-%`)));
      slug = resolveUniqueSlug(
        slug,
        existing.map((r) => r.slug),
      );
    }

    const [created] = await db
      .insert(artworks)
      .values({ ...parsed.data, slug, description: sanitizeHtml(parsed.data.description) })
      .returning();
    return reply.status(201).send({
      ...created,
      primaryAssetUrl: `/api/assets/${created.primaryAssetId}/file`,
    });
  });

  app.patch<{ Params: { id: string } }>('/api/admin/artworks/:id', { preHandler }, async (request, reply) => {
    const parsed = createArtworkSchema.partial().safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
    const [updated] = await db
      .update(artworks)
      .set({
        ...parsed.data,
        ...(parsed.data.description !== undefined ? { description: sanitizeHtml(parsed.data.description) } : {}),
        updatedAt: new Date(),
      })
      .where(eq(artworks.id, request.params.id))
      .returning();
    if (!updated) return reply.status(404).send({ error: 'Artwork not found' });
    return {
      ...updated,
      primaryAssetUrl: `/api/assets/${updated.primaryAssetId}/file`,
    };
  });

  app.delete<{ Params: { id: string } }>('/api/admin/artworks/:id', { preHandler }, async (request, reply) => {
    const [deleted] = await db.delete(artworks).where(eq(artworks.id, request.params.id)).returning();
    if (!deleted) return reply.status(404).send({ error: 'Artwork not found' });
    return { deleted: true, id: deleted.id };
  });

  // --- Exhibitions ---
  app.get('/api/admin/exhibitions', { preHandler }, async (request) => {
    const filterWhere = buildColumnFilters(request.query, {
      title: { type: 'text', column: exhibitions.title },
      slug: { type: 'text', column: exhibitions.slug },
      status: { type: 'enum', column: exhibitions.status, values: ['draft', 'scheduled', 'published', 'archived'] },
    });
    return queryPaginated<'title' | 'slug' | 'status' | 'createdAt', typeof exhibitions.$inferSelect>(
      db,
      exhibitions,
      {
        title: exhibitions.title,
        slug: exhibitions.slug,
        status: exhibitions.status,
        createdAt: exhibitions.createdAt,
      },
      'createdAt',
      request.query,
      (row) => ({
        ...row,
        posterUrl: row.posterAssetId ? `/api/assets/${row.posterAssetId}/file` : null,
      }),
      filterWhere,
    );
  });

  app.get<{ Params: { id: string } }>('/api/admin/exhibitions/:id', { preHandler }, async (request, reply) => {
    const row = await queryById<typeof exhibitions.$inferSelect>(db, exhibitions, exhibitions.id, request.params.id);
    if (!row) return reply.status(404).send({ error: 'Exhibition not found' });
    return {
      ...row,
      posterUrl: row.posterAssetId ? `/api/assets/${row.posterAssetId}/file` : null,
    };
  });

  app.post('/api/admin/exhibitions', { preHandler }, async (request, reply) => {
    const parsed = createExhibitionSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
    const { accessCode, startsAt, endsAt, ...rest } = parsed.data;
    const accessCodeHash = accessCode ? crypto.createHash('sha256').update(accessCode).digest('hex') : null;
    const [created] = await db
      .insert(exhibitions)
      .values({
        ...rest,
        startsAt: startsAt ? new Date(startsAt) : null,
        endsAt: endsAt ? new Date(endsAt) : null,
        accessCodeHash,
      })
      .returning();
    return reply.status(201).send(created);
  });

  app.patch<{ Params: { id: string } }>('/api/admin/exhibitions/:id', { preHandler }, async (request, reply) => {
    const parsed = createExhibitionSchema.partial().safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
    const { accessCode, startsAt, endsAt, ...rest } = parsed.data;
    const updatePayload: Record<string, unknown> = { ...rest, updatedAt: new Date() };
    if (startsAt !== undefined) updatePayload.startsAt = startsAt ? new Date(startsAt) : null;
    if (endsAt !== undefined) updatePayload.endsAt = endsAt ? new Date(endsAt) : null;
    if (accessCode !== undefined) {
      updatePayload.accessCodeHash = accessCode ? crypto.createHash('sha256').update(accessCode).digest('hex') : null;
    }

    const [updated] = await db
      .update(exhibitions)
      .set(updatePayload)
      .where(eq(exhibitions.id, request.params.id))
      .returning();
    if (!updated) return reply.status(404).send({ error: 'Exhibition not found' });
    return updated;
  });

  app.delete<{ Params: { id: string } }>('/api/admin/exhibitions/:id', { preHandler }, async (request, reply) => {
    const [deleted] = await db.delete(exhibitions).where(eq(exhibitions.id, request.params.id)).returning();
    if (!deleted) return reply.status(404).send({ error: 'Exhibition not found' });
    return { deleted: true, id: deleted.id };
  });

  // --- Exhibition Placements ---
  app.get<{ Params: { exhibitionId: string } }>(
    '/api/admin/exhibitions/:exhibitionId/placements',
    { preHandler },
    async (request) => {
      return db
        .select()
        .from(exhibitionPlacements)
        .where(eq(exhibitionPlacements.exhibitionId, request.params.exhibitionId));
    },
  );

  app.post<{ Params: { exhibitionId: string } }>(
    '/api/admin/exhibitions/:exhibitionId/placements',
    { preHandler },
    async (request, reply) => {
      const body = typeof request.body === 'object' && request.body !== null ? request.body : {};
      const parsed = createPlacementSchema.safeParse({
        ...body,
        exhibitionId: request.params.exhibitionId,
      });
      if (!parsed.success) return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });

      const [artwork] = await db
        .select({ id: artworks.id, editionSize: artworks.editionSize })
        .from(artworks)
        .where(eq(artworks.id, parsed.data.artworkId))
        .limit(1);

      if (!artwork) {
        return reply.status(404).send({ error: 'Artwork not found' });
      }

      const [{ value: placedCount }] = await db
        .select({ value: count() })
        .from(exhibitionPlacements)
        .where(
          and(
            eq(exhibitionPlacements.exhibitionId, request.params.exhibitionId),
            eq(exhibitionPlacements.artworkId, parsed.data.artworkId),
          ),
        );

      if (Number(placedCount ?? 0) >= artwork.editionSize) {
        return reply.status(409).send({
          error: 'Edition limit reached',
          code: 'EDITION_LIMIT_REACHED',
          editionSize: artwork.editionSize,
          placedCount: Number(placedCount ?? 0),
        });
      }

      const [created] = await db.insert(exhibitionPlacements).values(parsed.data).returning();
      return reply.status(201).send(created);
    },
  );

  app.patch<{ Params: { id: string } }>('/api/admin/placements/:id', { preHandler }, async (request, reply) => {
    const parsed = createPlacementSchema.partial().safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
    const [updated] = await db
      .update(exhibitionPlacements)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(exhibitionPlacements.id, request.params.id))
      .returning();
    if (!updated) return reply.status(404).send({ error: 'Placement not found' });
    return updated;
  });

  app.delete<{ Params: { id: string } }>('/api/admin/placements/:id', { preHandler }, async (request, reply) => {
    const [deleted] = await db
      .delete(exhibitionPlacements)
      .where(eq(exhibitionPlacements.id, request.params.id))
      .returning();
    if (!deleted) return reply.status(404).send({ error: 'Placement not found' });
    return { deleted: true, id: deleted.id };
  });

  app.delete<{ Params: { exhibitionId: string } }>(
    '/api/admin/exhibitions/:exhibitionId/placements',
    { preHandler },
    async (request) => {
      const deleted = await db
        .delete(exhibitionPlacements)
        .where(eq(exhibitionPlacements.exhibitionId, request.params.exhibitionId))
        .returning({ id: exhibitionPlacements.id });
      return {
        deleted: true,
        deletedCount: deleted.length,
        deletedIds: deleted.map((row) => row.id),
      };
    },
  );

  // --- Exhibition Decoration Placements ---
  app.get<{ Params: { exhibitionId: string } }>(
    '/api/admin/exhibitions/:exhibitionId/decoration-placements',
    { preHandler },
    async (request) => {
      return db
        .select()
        .from(exhibitionDecorationPlacements)
        .where(eq(exhibitionDecorationPlacements.exhibitionId, request.params.exhibitionId));
    },
  );

  app.post<{ Params: { exhibitionId: string } }>(
    '/api/admin/exhibitions/:exhibitionId/decoration-placements',
    { preHandler },
    async (request, reply) => {
      const body = typeof request.body === 'object' && request.body !== null ? request.body : {};
      const parsed = createDecorationPlacementSchema.safeParse({
        ...body,
        exhibitionId: request.params.exhibitionId,
      });
      if (!parsed.success) return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
      const [created] = await db.insert(exhibitionDecorationPlacements).values(parsed.data).returning();
      return reply.status(201).send(created);
    },
  );

  app.patch<{ Params: { id: string } }>(
    '/api/admin/decoration-placements/:id',
    { preHandler },
    async (request, reply) => {
      const parsed = updateDecorationPlacementSchema.safeParse(request.body);
      if (!parsed.success) return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
      const [updated] = await db
        .update(exhibitionDecorationPlacements)
        .set(parsed.data)
        .where(eq(exhibitionDecorationPlacements.id, request.params.id))
        .returning();
      if (!updated) return reply.status(404).send({ error: 'Decoration placement not found' });
      return updated;
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/admin/decoration-placements/:id',
    { preHandler },
    async (request, reply) => {
      const [deleted] = await db
        .delete(exhibitionDecorationPlacements)
        .where(eq(exhibitionDecorationPlacements.id, request.params.id))
        .returning();
      if (!deleted) return reply.status(404).send({ error: 'Decoration placement not found' });
      return { deleted: true, id: deleted.id };
    },
  );

  // --- Gallery Decoration Placements ---
  app.get<{ Params: { galleryId: string } }>(
    '/api/admin/galleries/:galleryId/decoration-placements',
    { preHandler },
    async (request) => {
      return db
        .select()
        .from(galleryDecorationPlacements)
        .where(eq(galleryDecorationPlacements.galleryId, request.params.galleryId));
    },
  );

  app.post<{ Params: { galleryId: string } }>(
    '/api/admin/galleries/:galleryId/decoration-placements',
    { preHandler },
    async (request, reply) => {
      const body = typeof request.body === 'object' && request.body !== null ? request.body : {};
      const parsed = createGalleryDecorationPlacementSchema.safeParse({
        ...body,
        galleryId: request.params.galleryId,
      });
      if (!parsed.success) return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
      const [created] = await db.insert(galleryDecorationPlacements).values(parsed.data).returning();
      return reply.status(201).send(created);
    },
  );

  app.patch<{ Params: { id: string } }>(
    '/api/admin/gallery-decoration-placements/:id',
    { preHandler },
    async (request, reply) => {
      const parsed = updateGalleryDecorationPlacementSchema.safeParse(request.body);
      if (!parsed.success) return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
      const [updated] = await db
        .update(galleryDecorationPlacements)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(eq(galleryDecorationPlacements.id, request.params.id))
        .returning();
      if (!updated) return reply.status(404).send({ error: 'Gallery decoration placement not found' });
      return updated;
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/admin/gallery-decoration-placements/:id',
    { preHandler },
    async (request, reply) => {
      const [deleted] = await db
        .delete(galleryDecorationPlacements)
        .where(eq(galleryDecorationPlacements.id, request.params.id))
        .returning();
      if (!deleted) return reply.status(404).send({ error: 'Gallery decoration placement not found' });
      return { deleted: true, id: deleted.id };
    },
  );

  // --- Inquiries & Subscribers ---
  app.get('/api/admin/inquiries', { preHandler }, async (request) => {
    const filterWhere = buildColumnFilters(request.query, {
      visitorName: { type: 'text', column: inquiries.visitorName },
      visitorEmail: { type: 'text', column: inquiries.visitorEmail },
      type: { type: 'enum', column: inquiries.type, values: ['purchase', 'info', 'viewing'] },
      status: {
        type: 'enum',
        column: inquiries.status,
        values: ['new', 'contacted', 'replied', 'reserved', 'won', 'lost', 'closed', 'spam'],
      },
      message: { type: 'text', column: inquiries.message },
    });
    return queryPaginated(
      db,
      inquiries,
      {
        visitorName: inquiries.visitorName,
        visitorEmail: inquiries.visitorEmail,
        type: inquiries.type,
        status: inquiries.status,
        createdAt: inquiries.createdAt,
      },
      'createdAt',
      request.query,
      undefined,
      filterWhere,
    );
  });

  app.get<{ Params: { id: string } }>('/api/admin/inquiries/:id', { preHandler }, async (request, reply) => {
    const row = await queryById(db, inquiries, inquiries.id, request.params.id);
    if (!row) return reply.status(404).send({ error: 'Inquiry not found' });
    return row;
  });

  app.patch<{ Params: { id: string } }>('/api/admin/inquiries/:id', { preHandler }, async (request, reply) => {
    const parsed = updateInquirySchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
    const { reservedUntil, ...rest } = parsed.data;
    const [updated] = await db
      .update(inquiries)
      .set({
        ...rest,
        ...(reservedUntil !== undefined ? { reservedUntil: reservedUntil ? new Date(reservedUntil) : null } : {}),
        updatedAt: new Date(),
      })
      .where(eq(inquiries.id, request.params.id))
      .returning();
    if (!updated) return reply.status(404).send({ error: 'Inquiry not found' });
    return updated;
  });

  app.get('/api/admin/subscribers', { preHandler }, async (request) => {
    const filterWhere = buildColumnFilters(request.query, {
      email: { type: 'text', column: newsletterSubscribers.email },
      name: { type: 'text', column: newsletterSubscribers.name },
      status: { type: 'enum', column: newsletterSubscribers.status, values: ['pending', 'confirmed', 'unsubscribed'] },
    });
    return queryPaginated(
      db,
      newsletterSubscribers,
      {
        email: newsletterSubscribers.email,
        name: newsletterSubscribers.name,
        status: newsletterSubscribers.status,
        createdAt: newsletterSubscribers.createdAt,
      },
      'createdAt',
      request.query,
      undefined,
      filterWhere,
    );
  });

  app.get<{ Params: { id: string } }>('/api/admin/subscribers/:id', { preHandler }, async (request, reply) => {
    const row = await queryById(db, newsletterSubscribers, newsletterSubscribers.id, request.params.id);
    if (!row) return reply.status(404).send({ error: 'Subscriber not found' });
    return row;
  });

  // --- Instance Settings ---
  app.get('/api/admin/settings', { preHandler }, async () => {
    const [row] = await db.select().from(instanceSettings).where(eq(instanceSettings.id, 1)).limit(1);
    return (
      row ?? {
        id: 1,
        galleryTitle: '3D Art Gallery',
        defaultLocale: 'en',
        imprintUrl: null,
        privacyPolicyUrl: null,
        defaultThemeConfig: null,
        webhookUrls: [],
        commerceSettings: null,
      }
    );
  });

  app.put('/api/admin/settings', { preHandler }, async (request, reply) => {
    const parsed = updateSettingsSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
    const [existing] = await db.select().from(instanceSettings).where(eq(instanceSettings.id, 1)).limit(1);
    if (!existing) {
      const [created] = await db
        .insert(instanceSettings)
        .values({ id: 1, ...parsed.data })
        .returning();
      return created;
    }
    const [updated] = await db
      .update(instanceSettings)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(instanceSettings.id, 1))
      .returning();
    return updated;
  });
}
