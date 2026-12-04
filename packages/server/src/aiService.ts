import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import {
  buildProtocolChatPayload,
  buildProtocolHeaders,
  buildProtocolTestPayload,
  DEFAULT_AI_SETTINGS,
  DEFAULT_AI_VISION_MAX_DIM,
  formatRichTextHtml,
  normalizeProtocolResponse,
  parseModelsResponse,
  resolveChatEndpointUrl,
  resolveModelsEndpointUrl,
  resolveProtocol,
  type AIChatMessage,
  type AIChatMessagePart,
  type AISettings,
  type SupportedLocale,
} from '@art-gallery/shared';
import type { Database } from './db/index.js';
import { instanceSettings } from './db/schema.js';

export type FetchFn = typeof fetch;

export interface ArtworkContextForAI {
  title?: string;
  kind?: string;
  medium?: string | null;
  year?: string | null;
  workNumber?: string | null;
  widthCm?: number | null;
  heightCm?: number | null;
  depthCm?: number | null;
  editionSize?: number | null;
  saleStatus?: string | null;
  priceCents?: number | null;
  currency?: string | null;
  canvasColor?: string | null;
  existingDescription?: string | null;
}

export interface ArtistContextForAI {
  name?: string | null;
  shortBio?: string | null;
  bio?: string | null;
  location?: string | null;
  birthYear?: number | null;
  website?: string | null;
}

export async function getEffectiveAISettings(db: Database): Promise<AISettings> {
  const [row] = await db
    .select({ aiSettings: instanceSettings.aiSettings })
    .from(instanceSettings)
    .where(eq(instanceSettings.id, 1))
    .limit(1);

  return {
    ...DEFAULT_AI_SETTINGS,
    ...(row?.aiSettings ?? {}),
  };
}

/**
 * Resizes (aspect-ratio preserving, without upscaling) and encodes an artwork image buffer
 * as a compact JPEG data URL for multimodal vision models.
 */
export async function prepareVisionImageDataUrl(
  buffer: Buffer,
  fallbackMimeType = 'image/jpeg',
  maxDim = DEFAULT_AI_VISION_MAX_DIM,
): Promise<string> {
  const clampedMaxDim = Math.max(256, Math.min(4096, Math.round(maxDim || DEFAULT_AI_VISION_MAX_DIM)));
  try {
    const jpeg = await sharp(buffer)
      .rotate()
      .resize(clampedMaxDim, clampedMaxDim, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 85 })
      .toBuffer();
    return `data:image/jpeg;base64,${jpeg.toString('base64')}`;
  } catch {
    const mime = fallbackMimeType && fallbackMimeType.startsWith('image/') ? fallbackMimeType : 'image/jpeg';
    return `data:${mime};base64,${buffer.toString('base64')}`;
  }
}

async function extractErrorMessage(res: Response): Promise<string> {
  const text = await res.text().catch(() => '');
  if (!text) return `HTTP ${res.status} ${res.statusText}`;
  try {
    const json = JSON.parse(text) as Record<string, unknown>;
    const errObj = json.error as Record<string, unknown> | string | undefined;
    if (typeof errObj === 'string' && errObj.trim()) return errObj.trim();
    if (errObj && typeof errObj === 'object' && typeof errObj.message === 'string' && errObj.message.trim()) {
      return errObj.message.trim();
    }
    if (typeof json.message === 'string' && json.message.trim()) return json.message.trim();
  } catch {
    // Plain text error body
  }
  return text.slice(0, 300);
}

export async function testAIConnection(
  settings: Partial<AISettings>,
  fetchImpl: FetchFn = fetch,
): Promise<{ ok: boolean; latencyMs: number; model: string; reply?: string; error?: string }> {
  const protocol = resolveProtocol(settings);
  const model = (settings.model || '').trim();
  const endpoint = resolveChatEndpointUrl(settings, model);
  const headers = buildProtocolHeaders(settings, false);
  const payload = buildProtocolTestPayload(settings, model);

  const startedAt = Date.now();
  try {
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(45_000),
    });
    const latencyMs = Date.now() - startedAt;
    if (!res.ok) {
      const errMsg = await extractErrorMessage(res);
      return { ok: false, latencyMs, model, error: errMsg };
    }
    const json = (await res.json()) as unknown;
    const normalized = normalizeProtocolResponse(protocol, json, model);
    return {
      ok: true,
      latencyMs,
      model: normalized.model || model,
      reply: normalized.content || 'OK',
    };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, latencyMs, model, error: message };
  }
}

export async function discoverAIModels(
  settings: Partial<AISettings>,
  fetchImpl: FetchFn = fetch,
): Promise<{ models: string[] }> {
  const protocol = resolveProtocol(settings);
  const endpoint = resolveModelsEndpointUrl(settings);
  const headers = buildProtocolHeaders(settings, true);

  const res = await fetchImpl(endpoint, {
    method: 'GET',
    headers,
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    const errMsg = await extractErrorMessage(res);
    throw new Error(errMsg);
  }
  const json = (await res.json()) as unknown;
  const models = parseModelsResponse(protocol, json, endpoint);
  return { models };
}

export function buildArtworkDescriptionMessages(params: {
  artwork: ArtworkContextForAI;
  artist?: ArtistContextForAI | null;
  imageDataUrl?: string | null;
  locale: SupportedLocale;
  descriptionPromptSuffix?: string;
}): AIChatMessage[] {
  const languageName = params.locale === 'de' ? 'German' : 'English';

  const systemPrompt = [
    'You are an experienced art historian and contemporary gallery curator.',
    `Write a compelling, vivid, and accurate artwork description in ${languageName} for an online 3D art gallery.`,
    'Carefully analyze the attached artwork image (if provided) together with the artwork metadata and artist biography.',
    'Focus on what is visually visible in the work — composition, color palette, mood, light, texture/technique, artistic expression, and curatorial interpretation.',
    'Treat the structured artwork metadata (dimensions, year, work/catalogue number, edition size, price, sale status, canvas color) strictly as background context: do NOT repeat or list these metadata facts in the description, as they are already shown to the visitor in a structured details table.',
    'Return ONLY the finished description as simple, semantic HTML without any styles: use basic tags such as <p>, <strong>, <em>, <h3>, <ul>, <li>, or <blockquote> where appropriate.',
    'Do NOT include inline style attributes, <style> tags, CSS classes, <html>/<body> wrappers, markdown formatting, code fences, or introductory phrases.',
  ].join(' ');

  const artworkLines: string[] = [];
  if (params.artwork.title) artworkLines.push(`Title: ${params.artwork.title}`);
  if (params.artwork.kind) artworkLines.push(`Kind: ${params.artwork.kind}`);
  if (params.artwork.medium) artworkLines.push(`Medium / Technique: ${params.artwork.medium}`);
  if (params.artwork.year) artworkLines.push(`Year: ${params.artwork.year}`);
  if (params.artwork.workNumber) artworkLines.push(`Work / Catalogue Number: ${params.artwork.workNumber}`);
  if (params.artwork.widthCm && params.artwork.heightCm) {
    const depthPart = params.artwork.depthCm ? ` × ${params.artwork.depthCm}` : '';
    artworkLines.push(`Dimensions: ${params.artwork.widthCm} × ${params.artwork.heightCm}${depthPart} cm`);
  }
  if (params.artwork.editionSize) {
    artworkLines.push(
      params.artwork.editionSize === 1 ? 'Edition: Unique original (1/1)' : `Edition size: ${params.artwork.editionSize}`,
    );
  }
  if (params.artwork.saleStatus) artworkLines.push(`Sale status: ${params.artwork.saleStatus}`);
  if (typeof params.artwork.priceCents === 'number' && params.artwork.priceCents > 0) {
    const currency = params.artwork.currency || 'EUR';
    artworkLines.push(`Price: ${(params.artwork.priceCents / 100).toFixed(2)} ${currency}`);
  }
  if (params.artwork.canvasColor) artworkLines.push(`Canvas / Side color: ${params.artwork.canvasColor}`);
  if (params.artwork.existingDescription?.trim()) {
    artworkLines.push(`Existing notes / draft description: ${params.artwork.existingDescription.trim()}`);
  }

  const artistLines: string[] = [];
  if (params.artist) {
    if (params.artist.name) artistLines.push(`Artist name: ${params.artist.name}`);
    if (params.artist.birthYear) artistLines.push(`Birth year: ${params.artist.birthYear}`);
    if (params.artist.location) artistLines.push(`Location: ${params.artist.location}`);
    if (params.artist.shortBio?.trim()) artistLines.push(`Short bio: ${params.artist.shortBio.trim()}`);
    if (params.artist.bio?.trim()) artistLines.push(`Full biography: ${params.artist.bio.trim()}`);
    if (params.artist.website?.trim()) artistLines.push(`Website: ${params.artist.website.trim()}`);
  }

  const sections: string[] = [];
  sections.push(`Please write an artwork description in ${languageName}.`);
  if (artworkLines.length > 0) {
    sections.push(`Artwork metadata:\n${artworkLines.join('\n')}`);
  }
  if (artistLines.length > 0) {
    sections.push(`Artist information:\n${artistLines.join('\n')}`);
  }
  const suffix = (params.descriptionPromptSuffix || '').trim();
  if (suffix) {
    sections.push(`Additional style and content instructions:\n${suffix}`);
  }

  const promptText = sections.join('\n\n');

  if (params.imageDataUrl) {
    const parts: AIChatMessagePart[] = [
      { type: 'text', text: promptText },
      { type: 'image_url', image_url: { url: params.imageDataUrl } },
    ];
    return [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: parts },
    ];
  }

  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: promptText },
  ];
}

/**
 * Normalizes LLM-generated artwork descriptions into clean, style-free, sanitized HTML.
 */
export function normalizeGeneratedDescriptionHtml(raw: string): string {
  let cleaned = (raw || '').trim();
  if (!cleaned) return '';

  // Unwrap accidental markdown code fences (e.g. ```html ... ```)
  const fenceMatch = cleaned.match(/^```(?:html|htm)?\s*\r?\n([\s\S]*?)\r?\n?```$/i);
  if (fenceMatch) {
    cleaned = fenceMatch[1].trim();
  }

  // Strip full-document wrappers if the model returned them
  cleaned = cleaned
    .replace(/<!DOCTYPE[^>]*>/gi, '')
    .replace(/<\s*head\b[^>]*>[\s\S]*?<\s*\/\s*head\s*>/gi, '')
    .replace(/<\/?\s*(?:html|body)\b[^>]*>/gi, '')
    // Remove inline style and class attributes to guarantee style-free semantic HTML
    .replace(/\s(?:style|class)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .trim();

  return formatRichTextHtml(cleaned);
}

export async function generateArtworkDescription(params: {
  settings: AISettings;
  artwork: ArtworkContextForAI;
  artist?: ArtistContextForAI | null;
  imageDataUrl?: string | null;
  locale: SupportedLocale;
  fetchImpl?: FetchFn;
}): Promise<{ description: string; model: string }> {
  const fetchImpl = params.fetchImpl ?? fetch;
  const protocol = resolveProtocol(params.settings);
  const model = (params.settings.model || '').trim();
  if (!params.settings.baseUrl.trim() || !model) {
    throw new Error('AI provider base URL and model must be configured');
  }

  const messages = buildArtworkDescriptionMessages({
    artwork: params.artwork,
    artist: params.artist,
    imageDataUrl: params.imageDataUrl,
    locale: params.locale,
    descriptionPromptSuffix: params.settings.descriptionPromptSuffix,
  });

  const endpoint = resolveChatEndpointUrl(params.settings, model);
  const headers = buildProtocolHeaders(params.settings, false);
  const payload = buildProtocolChatPayload(params.settings, messages, model);

  const res = await fetchImpl(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(120_000),
  });

  if (!res.ok) {
    const errMsg = await extractErrorMessage(res);
    throw new Error(errMsg);
  }

  const json = (await res.json()) as unknown;
  const normalized = normalizeProtocolResponse(protocol, json, model);
  const description = normalizeGeneratedDescriptionHtml(normalized.content);
  if (!description) {
    throw new Error('AI provider returned an empty description');
  }

  return {
    description,
    model: normalized.model || model,
  };
}
