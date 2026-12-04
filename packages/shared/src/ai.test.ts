import { describe, expect, it } from 'vitest';
import {
  AI_ENDPOINT_PRESETS,
  AI_PROTOCOL_INFO,
  aiSettingsSchema,
  buildProtocolChatPayload,
  buildProtocolHeaders,
  buildProtocolTestPayload,
  findMatchingPreset,
  generateArtworkDescriptionSchema,
  normalizeProtocolResponse,
  parseModelsResponse,
  resolveChatEndpointUrl,
  resolveModelsEndpointUrl,
  resolveProtocol,
  type AIChatMessage,
} from './ai.js';

describe('@art-gallery/shared AI provider adapter', () => {
  it('resolves protocols with safe default fallback', () => {
    expect(resolveProtocol({ protocol: 'anthropic' })).toBe('anthropic');
    expect(resolveProtocol({ protocol: 'gemini' })).toBe('gemini');
    expect(resolveProtocol({ protocol: 'openai_responses' })).toBe('openai_responses');
    expect(resolveProtocol({ protocol: 'ollama_native' })).toBe('ollama_native');
    expect(resolveProtocol({ protocol: 'azure_openai' })).toBe('azure_openai');
    expect(resolveProtocol({})).toBe('openai');
  });

  it('matches presets by protocol and URL', () => {
    expect(findMatchingPreset({ protocol: 'openai', baseUrl: 'https://api.openai.com/v1' })?.id).toBe('openai');
    expect(findMatchingPreset({ protocol: 'anthropic', baseUrl: 'https://api.anthropic.com/v1' })?.id).toBe(
      'anthropic',
    );
    expect(findMatchingPreset({ protocol: 'ollama_native', baseUrl: 'http://localhost:11434' })?.id).toBe(
      'ollama-native',
    );
    expect(findMatchingPreset({ protocol: 'openai', baseUrl: 'http://127.0.0.1:8787/api/antigravity/v1' })).toBeUndefined();
    expect(AI_ENDPOINT_PRESETS.length).toBeGreaterThan(10);
    expect(Object.keys(AI_PROTOCOL_INFO)).toHaveLength(6);
  });

  it('resolves chat and model endpoints for every protocol', () => {
    expect(resolveChatEndpointUrl({ protocol: 'openai', baseUrl: 'https://api.openai.com/v1' })).toBe(
      'https://api.openai.com/v1/chat/completions',
    );
    expect(resolveChatEndpointUrl({ protocol: 'anthropic', baseUrl: 'https://api.anthropic.com/v1' })).toBe(
      'https://api.anthropic.com/v1/messages',
    );
    expect(
      resolveChatEndpointUrl(
        { protocol: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta' },
        'gemini-2.5-flash',
      ),
    ).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent');
    expect(resolveChatEndpointUrl({ protocol: 'openai_responses', baseUrl: 'https://api.openai.com/v1' })).toBe(
      'https://api.openai.com/v1/responses',
    );
    expect(resolveChatEndpointUrl({ protocol: 'ollama_native', baseUrl: 'http://localhost:11434/v1' })).toBe(
      'http://localhost:11434/api/chat',
    );
    expect(
      resolveChatEndpointUrl({
        protocol: 'azure_openai',
        baseUrl: 'https://myres.openai.azure.com/openai/deployments/mydep',
        azureApiVersion: '2024-10-21',
      }),
    ).toBe('https://myres.openai.azure.com/openai/deployments/mydep/chat/completions?api-version=2024-10-21');

    expect(resolveModelsEndpointUrl({ protocol: 'ollama_native', baseUrl: 'http://localhost:11434' })).toBe(
      'http://localhost:11434/api/tags',
    );
    expect(
      resolveModelsEndpointUrl({ protocol: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta' }),
    ).toBe('https://generativelanguage.googleapis.com/v1beta/models');
  });

  it('builds protocol-specific auth headers', () => {
    expect(buildProtocolHeaders({ protocol: 'openai', apiKey: 'sk-1' }).Authorization).toBe('Bearer sk-1');
    expect(buildProtocolHeaders({ protocol: 'anthropic', apiKey: 'sk-ant-1' })['x-api-key']).toBe('sk-ant-1');
    expect(buildProtocolHeaders({ protocol: 'gemini', apiKey: 'AIza1' })['x-goog-api-key']).toBe('AIza1');
    expect(buildProtocolHeaders({ protocol: 'azure_openai', apiKey: 'az-1' })['api-key']).toBe('az-1');
    expect(buildProtocolHeaders({ protocol: 'openai', apiKey: '' }, true)['Content-Type']).toBeUndefined();
  });

  it('converts multimodal vision messages across protocols', () => {
    const messages: AIChatMessage[] = [
      { role: 'system', content: 'You are a curator.' },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Describe this artwork.' },
          { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAAA' } },
        ],
      },
    ];

    const anthropic = buildProtocolChatPayload({ protocol: 'anthropic' }, messages, 'claude-sonnet-4-5');
    expect(anthropic.system).toBe('You are a curator.');
    const anthBlocks = (anthropic.messages as Array<{ content: Array<{ type: string; source?: { data: string } }> }>)[0]
      .content;
    expect(anthBlocks[1]).toMatchObject({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AAAA' } });

    const gemini = buildProtocolChatPayload({ protocol: 'gemini' }, messages, 'gemini-2.5-flash');
    expect(gemini.systemInstruction).toEqual({ parts: [{ text: 'You are a curator.' }] });
    const gemParts = (gemini.contents as Array<{ parts: unknown[] }>)[0].parts;
    expect(gemParts[1]).toEqual({ inlineData: { mimeType: 'image/jpeg', data: 'AAAA' } });

    const ollama = buildProtocolChatPayload({ protocol: 'ollama_native', ollamaNumCtx: 16384 }, messages, 'gemma3:12b');
    const ollamaUser = (ollama.messages as Array<{ images?: string[] }>)[1];
    expect(ollamaUser.images).toEqual(['AAAA']);
    expect((ollama.options as { num_ctx: number }).num_ctx).toBe(16384);

    const responses = buildProtocolChatPayload({ protocol: 'openai_responses', reasoningEffort: 'medium' }, messages, 'gpt-4.1');
    expect(responses.instructions).toBe('You are a curator.');
    expect(responses.reasoning).toEqual({ effort: 'medium' });
  });

  it('normalizes responses and parses model lists for all protocols', () => {
    expect(
      normalizeProtocolResponse('openai', { model: 'gpt-4o', choices: [{ message: { content: 'Hello' } }] }),
    ).toEqual({ model: 'gpt-4o', content: 'Hello' });
    expect(
      normalizeProtocolResponse('anthropic', { model: 'claude', content: [{ type: 'text', text: 'Hi' }] }),
    ).toEqual({ model: 'claude', content: 'Hi' });
    expect(
      normalizeProtocolResponse('gemini', {
        modelVersion: 'gemini-2.5-flash',
        candidates: [{ content: { parts: [{ text: 'Vibrant canvas' }] } }],
      }),
    ).toEqual({ model: 'gemini-2.5-flash', content: 'Vibrant canvas' });
    expect(
      normalizeProtocolResponse('openai_responses', { model: 'gpt-4.1', output_text: 'Detailed prose' }),
    ).toEqual({ model: 'gpt-4.1', content: 'Detailed prose' });
    expect(
      normalizeProtocolResponse('ollama_native', { model: 'gemma3', message: { content: 'Local desc' } }),
    ).toEqual({ model: 'gemma3', content: 'Local desc' });

    expect(parseModelsResponse('ollama_native', { models: [{ name: 'gemma3:12b' }] }, '')).toEqual(['gemma3:12b']);
    expect(
      parseModelsResponse(
        'gemini',
        { models: [{ name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] }] },
        '',
      ),
    ).toEqual(['gemini-2.5-flash']);
    expect(parseModelsResponse('openai', { data: [{ id: 'gpt-4o' }] }, 'https://api.openai.com/v1/models')).toEqual([
      'gpt-4o',
    ]);
  });

  it('validates settings and generation schemas', () => {
    const parsed = aiSettingsSchema.parse({
      enabled: true,
      protocol: 'openai',
      baseUrl: '/api/antigravity/v1',
      model: 'gemini-3.8-flash-medium',
      descriptionPromptSuffix: 'Keep it poetic and concise.',
    });
    expect(parsed.descriptionPromptSuffix).toBe('Keep it poetic and concise.');
    expect(buildProtocolTestPayload(parsed, parsed.model)).toMatchObject({ model: 'gemini-3.8-flash-medium' });

    const gen = generateArtworkDescriptionSchema.parse({
      title: 'Sunset Study',
      locale: 'de',
      widthCm: 100,
      heightCm: 80,
    });
    expect(gen.title).toBe('Sunset Study');
    expect(gen.locale).toBe('de');
  });
});
