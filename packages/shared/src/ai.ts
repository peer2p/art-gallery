import { z } from 'zod';

export const AI_PROVIDER_PROTOCOLS = [
  'openai',
  'anthropic',
  'gemini',
  'openai_responses',
  'ollama_native',
  'azure_openai',
] as const;

export type AIProviderProtocol = (typeof AI_PROVIDER_PROTOCOLS)[number];

export const aiProviderProtocolSchema = z.enum(AI_PROVIDER_PROTOCOLS);

export const DEFAULT_AZURE_API_VERSION = '2024-10-21';
export const DEFAULT_ANTHROPIC_MAX_TOKENS = 4096;
export const DEFAULT_OLLAMA_NUM_CTX = 32768;

export interface AIProtocolInfo {
  id: AIProviderProtocol;
  label: string;
  shortBadge: string;
  description: string;
  authSummary: string;
  urlPlaceholder: string;
  keyPlaceholder: string;
  modelPlaceholder: string;
  modelsPathLabel: string;
}

export const AI_PROTOCOL_INFO: Record<AIProviderProtocol, AIProtocolInfo> = {
  openai: {
    id: 'openai',
    label: 'OpenAI Chat Completions (/v1/chat/completions)',
    shortBadge: 'OpenAI',
    description:
      'Universal standard used by OpenAI, OpenRouter, DeepSeek, Mistral, Groq, xAI, Ollama, LM Studio, vLLM, llama.cpp, and any custom OpenAI-compatible HTTP endpoint.',
    authSummary: 'Authorization: Bearer <API Key>',
    urlPlaceholder: 'https://api.openai.com/v1',
    keyPlaceholder: 'sk-... (optional for local servers)',
    modelPlaceholder: 'gpt-4o',
    modelsPathLabel: '/models',
  },
  anthropic: {
    id: 'anthropic',
    label: 'Anthropic / Claude Messages (/v1/messages)',
    shortBadge: 'Claude',
    description:
      'Native Anthropic Messages API with Vision support. Also compatible with Anthropic-format gateways (DeepSeek Anthropic, LiteLLM).',
    authSummary: 'x-api-key + anthropic-version',
    urlPlaceholder: 'https://api.anthropic.com/v1',
    keyPlaceholder: 'sk-ant-...',
    modelPlaceholder: 'claude-sonnet-4-5',
    modelsPathLabel: '/v1/models',
  },
  gemini: {
    id: 'gemini',
    label: 'Google Gemini Native (:generateContent)',
    shortBadge: 'Gemini Native',
    description:
      'Native Google Gemini REST API with inline multimodal Vision support.',
    authSummary: 'x-goog-api-key',
    urlPlaceholder: 'https://generativelanguage.googleapis.com/v1beta',
    keyPlaceholder: 'AIza...',
    modelPlaceholder: 'gemini-2.5-flash',
    modelsPathLabel: '/v1beta/models',
  },
  openai_responses: {
    id: 'openai_responses',
    label: 'OpenAI Responses API (/v1/responses)',
    shortBadge: 'Responses',
    description:
      'Next-generation OpenAI Responses API designed for reasoning and vision models (o3, o4-mini, GPT-4.1+) with configurable reasoning effort.',
    authSummary: 'Authorization: Bearer <API Key>',
    urlPlaceholder: 'https://api.openai.com/v1',
    keyPlaceholder: 'sk-...',
    modelPlaceholder: 'gpt-4.1',
    modelsPathLabel: '/models',
  },
  ollama_native: {
    id: 'ollama_native',
    label: 'Ollama Native (/api/chat)',
    shortBadge: 'Ollama Native',
    description:
      'Native Ollama API that lets you configure Context Window (num_ctx) explicitly for local multimodal models.',
    authSummary: 'Localhost (API key optional)',
    urlPlaceholder: 'http://localhost:11434',
    keyPlaceholder: 'Optional (only needed behind an auth proxy)',
    modelPlaceholder: 'gemma3:12b',
    modelsPathLabel: '/api/tags',
  },
  azure_openai: {
    id: 'azure_openai',
    label: 'Azure OpenAI / AI Foundry (api-key)',
    shortBadge: 'Azure',
    description:
      'Enterprise Azure OpenAI & Azure AI Foundry endpoint using the native api-key header and configurable api-version.',
    authSummary: 'api-key header + ?api-version=...',
    urlPlaceholder: 'https://YOUR-RESOURCE.openai.azure.com/openai/deployments/YOUR-DEPLOYMENT',
    keyPlaceholder: 'Azure API Key',
    modelPlaceholder: 'gpt-4o (or deployment name)',
    modelsPathLabel: '/openai/models',
  },
};

export interface AIEndpointPreset {
  id: string;
  label: string;
  shortLabel?: string;
  category: 'native' | 'cloud' | 'local';
  protocol: AIProviderProtocol;
  baseUrl: string;
  defaultModel: string;
  suggestedModels?: string[];
  requiresKey: boolean;
  description: string;
  featured?: boolean;
  maxTokens?: number;
  ollamaNumCtx?: number;
  azureApiVersion?: string;
  reasoningEffort?: '' | 'low' | 'medium' | 'high';
}

export const AI_ENDPOINT_PRESETS: AIEndpointPreset[] = [
  // --- Native & Primary APIs ---
  {
    id: 'openai',
    label: 'OpenAI (Chat Completions)',
    shortLabel: 'OpenAI',
    category: 'native',
    protocol: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o',
    suggestedModels: ['gpt-4o', 'gpt-4.1', 'gpt-4o-mini', 'o3-mini'],
    requiresKey: true,
    description: 'Standard OpenAI Chat Completions API (/v1/chat/completions).',
    featured: true,
  },
  {
    id: 'anthropic',
    label: 'Anthropic Claude (Native Messages API)',
    shortLabel: 'Claude',
    category: 'native',
    protocol: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-sonnet-4-5',
    suggestedModels: [
      'claude-sonnet-4-5',
      'claude-opus-4-1',
      'claude-3-7-sonnet-latest',
      'claude-3-5-sonnet-latest',
      'claude-3-5-haiku-latest',
    ],
    requiresKey: true,
    description: 'Direct Anthropic Messages API with high-quality multimodal vision understanding.',
    featured: true,
    maxTokens: DEFAULT_ANTHROPIC_MAX_TOKENS,
  },
  {
    id: 'gemini-native',
    label: 'Google Gemini Flash (Native API)',
    shortLabel: 'Gemini Native',
    category: 'native',
    protocol: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-2.5-flash',
    suggestedModels: [
      'gemini-2.5-flash',
      'gemini-2.5-pro',
      'gemini-3-flash-preview',
      'gemini-3.1-pro-preview',
    ],
    requiresKey: true,
    description: 'Native Google Gemini API (:generateContent) with inline Vision support.',
    featured: true,
  },
  {
    id: 'gemini-native-pro',
    label: 'Google Gemini Pro (Native API)',
    shortLabel: 'Gemini Pro',
    category: 'native',
    protocol: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-2.5-pro',
    suggestedModels: ['gemini-2.5-pro', 'gemini-3.1-pro-preview', 'gemini-2.5-flash'],
    requiresKey: true,
    description: 'Native Google Gemini Pro API for rich, nuanced art-historical analysis.',
  },
  {
    id: 'openai-responses',
    label: 'OpenAI (Responses API)',
    shortLabel: 'Responses API',
    category: 'native',
    protocol: 'openai_responses',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4.1',
    suggestedModels: ['gpt-4.1', 'gpt-4o', 'o4-mini', 'o3'],
    requiresKey: true,
    description: 'OpenAI Responses API (/v1/responses) with reasoning effort controls.',
    featured: true,
    reasoningEffort: '',
  },
  {
    id: 'azure-openai',
    label: 'Azure OpenAI / AI Foundry',
    shortLabel: 'Azure OpenAI',
    category: 'native',
    protocol: 'azure_openai',
    baseUrl: 'https://YOUR-RESOURCE.openai.azure.com/openai/deployments/YOUR-DEPLOYMENT',
    defaultModel: 'gpt-4o',
    suggestedModels: ['gpt-4o', 'gpt-4.1', 'gpt-4o-mini'],
    requiresKey: true,
    description: 'Enterprise Azure OpenAI deployment using api-key header and configurable api-version.',
    azureApiVersion: DEFAULT_AZURE_API_VERSION,
  },

  // --- Cloud OpenAI-Compatible & Gateways ---
  {
    id: 'openrouter',
    label: 'OpenRouter (Multi-Provider)',
    shortLabel: 'OpenRouter',
    category: 'cloud',
    protocol: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-4o',
    suggestedModels: [
      'openai/gpt-4o',
      'anthropic/claude-sonnet-4',
      'google/gemini-2.5-pro',
      'google/gemini-2.5-flash',
    ],
    requiresKey: true,
    description: 'Single API key gateway to Claude, GPT, Gemini, DeepSeek, Llama, and Qwen models.',
    featured: true,
  },
  {
    id: 'deepseek',
    label: 'DeepSeek (OpenAI API)',
    category: 'cloud',
    protocol: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    suggestedModels: ['deepseek-chat', 'deepseek-reasoner'],
    requiresKey: true,
    description: 'DeepSeek cloud API via OpenAI-compatible chat completions.',
  },
  {
    id: 'mistral',
    label: 'Mistral AI',
    category: 'cloud',
    protocol: 'openai',
    baseUrl: 'https://api.mistral.ai/v1',
    defaultModel: 'pixtral-large-latest',
    suggestedModels: ['pixtral-large-latest', 'mistral-large-latest'],
    requiresKey: true,
    description: 'Mistral AI cloud models including Pixtral Vision and Mistral Large.',
  },
  {
    id: 'groq',
    label: 'Groq (Fast Inference)',
    category: 'cloud',
    protocol: 'openai',
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'meta-llama/llama-4-scout-17b-16e-instruct',
    suggestedModels: ['meta-llama/llama-4-scout-17b-16e-instruct', 'llama-3.3-70b-versatile'],
    requiresKey: true,
    description: 'Ultra-low-latency cloud inference for open-weight models via Groq.',
  },
  {
    id: 'xai',
    label: 'xAI (Grok)',
    category: 'cloud',
    protocol: 'openai',
    baseUrl: 'https://api.x.ai/v1',
    defaultModel: 'grok-2-vision-1212',
    suggestedModels: ['grok-2-vision-1212', 'grok-3', 'grok-3-mini'],
    requiresKey: true,
    description: 'xAI Grok models via OpenAI-compatible API.',
  },

  // --- Local & Self-Hosted Servers ---
  {
    id: 'ollama-native',
    label: 'Ollama (Native API — Custom Context)',
    shortLabel: 'Ollama Native',
    category: 'local',
    protocol: 'ollama_native',
    baseUrl: 'http://localhost:11434',
    defaultModel: 'gemma3:12b',
    suggestedModels: ['gemma3:12b', 'gemma3:27b', 'llama3.2-vision:latest', 'qwen2.5vl:7b'],
    requiresKey: false,
    description: 'Recommended for local Ollama with explicit Context Window (num_ctx) and native Vision.',
    featured: true,
    ollamaNumCtx: DEFAULT_OLLAMA_NUM_CTX,
  },
  {
    id: 'ollama',
    label: 'Ollama (OpenAI Compat)',
    category: 'local',
    protocol: 'openai',
    baseUrl: 'http://localhost:11434/v1',
    defaultModel: 'gemma3:12b',
    suggestedModels: ['gemma3:12b', 'gemma3:27b', 'llama3.2-vision:latest'],
    requiresKey: false,
    description: 'Local Ollama via OpenAI-compatible /v1 endpoint.',
  },
  {
    id: 'lmstudio',
    label: 'LM Studio (Local)',
    shortLabel: 'LM Studio',
    category: 'local',
    protocol: 'openai',
    baseUrl: 'http://localhost:1234/v1',
    defaultModel: 'local-model',
    suggestedModels: ['local-model'],
    requiresKey: false,
    description: 'Local LM Studio OpenAI-compatible server.',
    featured: true,
  },
  {
    id: 'llamacpp',
    label: 'llama.cpp Server (Local)',
    category: 'local',
    protocol: 'openai',
    baseUrl: 'http://localhost:8080/v1',
    defaultModel: 'local-model',
    suggestedModels: ['local-model'],
    requiresKey: false,
    description: 'Local llama-server OpenAI-compatible endpoint.',
  },
];

export const DEFAULT_AI_VISION_MAX_DIM = 768;

export const AI_VISION_MAX_DIM_OPTIONS = [512, 768, 1024, 2048] as const;

export const aiSettingsSchema = z.object({
  enabled: z.boolean().default(false),
  protocol: aiProviderProtocolSchema.default('openai'),
  baseUrl: z.string().trim().max(500).default(''),
  apiKey: z.string().max(500).default(''),
  clearApiKey: z.boolean().optional(),
  model: z.string().trim().max(200).default(''),
  temperature: z.number().min(0).max(2).optional(),
  maxTokens: z.number().int().min(64).max(32768).optional(),
  azureApiVersion: z.string().trim().max(64).optional(),
  ollamaNumCtx: z.number().int().min(2048).max(262144).optional(),
  reasoningEffort: z.enum(['', 'low', 'medium', 'high']).optional(),
  visionMaxDim: z.number().int().min(256).max(4096).default(DEFAULT_AI_VISION_MAX_DIM),
  descriptionPromptSuffix: z.string().max(4000).default(''),
});

export type AISettings = Omit<z.infer<typeof aiSettingsSchema>, 'clearApiKey'>;

export type AISettingsUpdateInput = z.infer<typeof aiSettingsSchema>;

export interface AISettingsPublicResponse extends Omit<AISettings, 'apiKey'> {
  apiKey: '';
  hasApiKey: boolean;
}

export const DEFAULT_AI_SETTINGS: AISettings = {
  enabled: false,
  protocol: 'openai',
  baseUrl: 'https://api.openai.com/v1',
  apiKey: '',
  model: 'gpt-4o',
  temperature: 0.7,
  visionMaxDim: DEFAULT_AI_VISION_MAX_DIM,
  descriptionPromptSuffix: '',
};

export const aiEndpointProbeSchema = z.object({
  protocol: aiProviderProtocolSchema.default('openai'),
  baseUrl: z.string().trim().min(1).max(500),
  apiKey: z.string().max(500).optional().default(''),
  model: z.string().trim().max(200).optional().default(''),
  azureApiVersion: z.string().trim().max(64).optional(),
  ollamaNumCtx: z.number().int().min(2048).max(262144).optional(),
  reasoningEffort: z.enum(['', 'low', 'medium', 'high']).optional(),
});

export type AIEndpointProbeInput = z.infer<typeof aiEndpointProbeSchema>;

export const generateArtworkDescriptionSchema = z.object({
  artworkId: z.string().uuid().optional().nullable(),
  artistId: z.string().uuid().optional().nullable(),
  primaryAssetId: z.string().uuid().optional().nullable(),
  imageDataUrl: z.string().max(15_000_000).optional().nullable(),
  locale: z.enum(['en', 'de']).default('de'),
  title: z.string().max(200).optional().default(''),
  kind: z.enum(['painting', 'sculpture', '']).optional().default('painting'),
  medium: z.string().max(200).optional().nullable(),
  year: z.string().max(40).optional().nullable(),
  workNumber: z.string().max(80).optional().nullable(),
  widthCm: z.number().positive().optional().nullable(),
  heightCm: z.number().positive().optional().nullable(),
  depthCm: z.number().positive().optional().nullable(),
  editionSize: z.number().int().positive().optional().nullable(),
  saleStatus: z.string().max(40).optional().nullable(),
  priceCents: z.number().int().nonnegative().optional().nullable(),
  currency: z.string().max(8).optional().nullable(),
  canvasColor: z.string().max(32).optional().nullable(),
  existingDescription: z.string().max(4000).optional().nullable(),
});

export type GenerateArtworkDescriptionInput = z.infer<typeof generateArtworkDescriptionSchema>;

export function resolveProtocol(cfg?: Partial<AISettings>): AIProviderProtocol {
  const raw = cfg?.protocol;
  if (
    raw === 'openai' ||
    raw === 'anthropic' ||
    raw === 'gemini' ||
    raw === 'openai_responses' ||
    raw === 'ollama_native' ||
    raw === 'azure_openai'
  ) {
    return raw;
  }
  return 'openai';
}

export function findMatchingPreset(cfg: Partial<AISettings>): AIEndpointPreset | undefined {
  const protocol = resolveProtocol(cfg);
  const url = (cfg.baseUrl || '').trim().replace(/\/+$/, '').toLowerCase();
  const model = (cfg.model || '').trim().toLowerCase();
  if (!url) return undefined;

  const sameProtoAndUrl = AI_ENDPOINT_PRESETS.filter(
    (p) => p.protocol === protocol && p.baseUrl.replace(/\/+$/, '').toLowerCase() === url,
  );
  if (sameProtoAndUrl.length === 1) return sameProtoAndUrl[0];
  if (sameProtoAndUrl.length > 1) {
    const byModel = sameProtoAndUrl.find(
      (p) =>
        p.defaultModel.toLowerCase() === model ||
        (p.suggestedModels || []).some((m) => m.toLowerCase() === model),
    );
    return byModel || sameProtoAndUrl[0];
  }
  return undefined;
}

export function resolveChatEndpointUrl(cfg: Partial<AISettings>, activeModel?: string): string {
  const protocol = resolveProtocol(cfg);
  const raw = (cfg.baseUrl ?? '').trim().replace(/\/+$/, '');
  const model = (activeModel ?? cfg.model ?? '').trim().replace(/^models\//i, '');

  switch (protocol) {
    case 'anthropic': {
      if (raw.endsWith('/messages')) return raw;
      if (raw.endsWith('/v1')) return `${raw}/messages`;
      return `${raw}/v1/messages`;
    }
    case 'gemini': {
      if (/:generateContent(\?|$)/i.test(raw)) return raw;
      const base = raw.replace(/\/openai$/i, '').replace(/\/models$/i, '');
      return `${base}/models/${encodeURIComponent(model || 'gemini-2.5-flash')}:generateContent`;
    }
    case 'openai_responses': {
      if (raw.endsWith('/responses')) return raw;
      if (raw.endsWith('/chat/completions')) {
        return raw.replace(/\/chat\/completions$/, '/responses');
      }
      return `${raw}/responses`;
    }
    case 'ollama_native': {
      const root = raw
        .replace(/\/api\/chat$/i, '')
        .replace(/\/api\/tags$/i, '')
        .replace(/\/v1\/chat\/completions$/i, '')
        .replace(/\/v1$/i, '');
      return `${root}/api/chat`;
    }
    case 'azure_openai': {
      const apiVersion = (cfg.azureApiVersion || DEFAULT_AZURE_API_VERSION).trim();
      const attachVersion = (u: string): string => {
        if (!apiVersion || /[?&]api-version=/i.test(u) || /\/openai\/v1(\/|$)/i.test(u)) {
          return u;
        }
        return `${u}${u.includes('?') ? '&' : '?'}api-version=${encodeURIComponent(apiVersion)}`;
      };
      if (raw.includes('/chat/completions')) {
        return attachVersion(raw);
      }
      if (/\/openai\/deployments\/[^/]+$/i.test(raw) || /\/openai\/v1$/i.test(raw)) {
        return attachVersion(`${raw}/chat/completions`);
      }
      const deployment = encodeURIComponent(model || 'gpt-4o');
      return attachVersion(`${raw}/openai/deployments/${deployment}/chat/completions`);
    }
    case 'openai':
    default: {
      if (raw.endsWith('/chat/completions')) return raw;
      return `${raw}/chat/completions`;
    }
  }
}

export function resolveModelsEndpointUrl(cfg: Partial<AISettings>): string {
  const protocol = resolveProtocol(cfg);
  const raw = (cfg.baseUrl ?? '').trim().replace(/\/+$/, '');

  switch (protocol) {
    case 'anthropic': {
      if (raw.endsWith('/models')) return raw;
      if (raw.endsWith('/messages')) return raw.replace(/\/messages$/, '/models');
      if (raw.endsWith('/v1')) return `${raw}/models`;
      return `${raw}/v1/models`;
    }
    case 'gemini': {
      const base = raw
        .replace(/\/models\/[^/]+:generateContent.*$/i, '')
        .replace(/\/openai$/i, '')
        .replace(/\/models$/i, '');
      return `${base}/models`;
    }
    case 'openai_responses': {
      if (raw.endsWith('/models')) return raw;
      if (raw.endsWith('/responses')) return raw.replace(/\/responses$/, '/models');
      if (raw.endsWith('/chat/completions')) return raw.replace(/\/chat\/completions$/, '/models');
      return `${raw}/models`;
    }
    case 'ollama_native': {
      const root = raw
        .replace(/\/api\/chat$/i, '')
        .replace(/\/api\/tags$/i, '')
        .replace(/\/v1\/chat\/completions$/i, '')
        .replace(/\/v1$/i, '');
      return `${root}/api/tags`;
    }
    case 'azure_openai': {
      const apiVersion = (cfg.azureApiVersion || DEFAULT_AZURE_API_VERSION).trim();
      if (/\/openai\/v1$/i.test(raw)) {
        return `${raw}/models`;
      }
      const root = raw.replace(/\/openai\/deployments\/.*$/i, '').replace(/\/openai\/models.*$/i, '');
      const base = `${root}/openai/models`;
      return apiVersion ? `${base}?api-version=${encodeURIComponent(apiVersion)}` : base;
    }
    case 'openai':
    default: {
      if (raw.endsWith('/chat/completions')) return raw.replace(/\/chat\/completions$/, '/models');
      if (raw.endsWith('/models')) return raw;
      return `${raw}/models`;
    }
  }
}

export function buildProtocolHeaders(
  cfg: Partial<AISettings>,
  isGetRequest = false,
): Record<string, string> {
  const protocol = resolveProtocol(cfg);
  const apiKey = (cfg.apiKey || '').trim();
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (!isGetRequest) {
    headers['Content-Type'] = 'application/json';
  }

  switch (protocol) {
    case 'anthropic':
      headers['anthropic-version'] = '2023-06-01';
      if (apiKey) {
        headers['x-api-key'] = apiKey;
      }
      break;
    case 'gemini':
      if (apiKey) {
        headers['x-goog-api-key'] = apiKey;
      }
      break;
    case 'azure_openai':
      if (apiKey) {
        headers['api-key'] = apiKey;
      }
      break;
    case 'ollama_native':
    case 'openai_responses':
    case 'openai':
    default:
      if (apiKey) {
        headers['Authorization'] = `Bearer ${apiKey}`;
      }
      break;
  }

  return headers;
}

export function parseModelsResponse(
  protocol: AIProviderProtocol,
  json: unknown,
  url: string,
): string[] {
  const obj = json as Record<string, unknown> | unknown[] | null;
  if (!obj) return [];

  if (protocol === 'ollama_native') {
    const models = !Array.isArray(obj) && Array.isArray(obj.models) ? obj.models : [];
    return Array.from(
      new Set(
        models
          .map((item) => {
            if (typeof item === 'string') return item;
            const rec = item as Record<string, unknown>;
            return String(rec?.name || rec?.model || '');
          })
          .filter((id) => id.length > 0),
      ),
    );
  }

  if (protocol === 'gemini') {
    const models = !Array.isArray(obj) && Array.isArray(obj.models) ? obj.models : [];
    const filtered = models.filter((item) => {
      if (!item || typeof item !== 'object') return true;
      const rec = item as Record<string, unknown>;
      if (!Array.isArray(rec.supportedGenerationMethods)) return true;
      return rec.supportedGenerationMethods.includes('generateContent');
    });
    return Array.from(
      new Set(
        filtered
          .map((item) => {
            const rawId =
              typeof item === 'string'
                ? item
                : String((item as Record<string, unknown>)?.name || (item as Record<string, unknown>)?.id || '');
            return rawId.replace(/^models\//i, '');
          })
          .filter((id) => id.length > 0),
      ),
    );
  }

  const list: unknown[] = Array.isArray(obj)
    ? obj
    : Array.isArray(obj.data)
      ? obj.data
      : Array.isArray(obj.models)
        ? obj.models
        : [];
  const isGeminiOpenAICompat = url.toLowerCase().includes('generativelanguage.googleapis.com');
  return Array.from(
    new Set(
      list
        .map((item) => {
          const rawId =
            typeof item === 'string'
              ? item
              : String((item as Record<string, unknown>)?.id || (item as Record<string, unknown>)?.name || '');
          return isGeminiOpenAICompat ? rawId.replace(/^models\//i, '') : rawId;
        })
        .filter((id) => id.length > 0),
    ),
  );
}

export interface AIChatMessagePart {
  type: 'text' | 'image_url';
  text?: string;
  image_url?: { url: string };
}

export interface AIChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | AIChatMessagePart[];
}

function parseDataUrl(url: string): { mimeType: string; data: string } | null {
  const match = /^data:([^;,]+);base64,(.+)$/i.exec((url || '').trim());
  if (!match) return null;
  return { mimeType: match[1], data: match[2] };
}

function extractTextFromContent(content: string | AIChatMessagePart[]): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (part?.type === 'text' ? part.text || '' : ''))
      .filter(Boolean)
      .join('\n');
  }
  return '';
}

export function buildProtocolChatPayload(
  cfg: Partial<AISettings>,
  messages: AIChatMessage[],
  activeModel: string,
  options?: { maxTokensOverride?: number },
): Record<string, unknown> {
  const protocol = resolveProtocol(cfg);

  switch (protocol) {
    case 'anthropic': {
      const systemParts: string[] = [];
      const outMessages: Array<{ role: 'user' | 'assistant'; content: unknown[] }> = [];

      for (const msg of messages) {
        if (msg.role === 'system') {
          const txt = extractTextFromContent(msg.content);
          if (txt) systemParts.push(txt);
          continue;
        }
        const blocks: unknown[] = [];
        if (typeof msg.content === 'string') {
          if (msg.content) blocks.push({ type: 'text', text: msg.content });
        } else {
          for (const part of msg.content) {
            if (part.type === 'text' && part.text) {
              blocks.push({ type: 'text', text: part.text });
            } else if (part.type === 'image_url' && part.image_url?.url) {
              const parsed = parseDataUrl(part.image_url.url);
              if (parsed) {
                blocks.push({
                  type: 'image',
                  source: { type: 'base64', media_type: parsed.mimeType, data: parsed.data },
                });
              } else {
                blocks.push({
                  type: 'image',
                  source: { type: 'url', url: part.image_url.url },
                });
              }
            }
          }
        }
        if (blocks.length > 0) {
          outMessages.push({ role: msg.role, content: blocks });
        }
      }

      const body: Record<string, unknown> = {
        model: activeModel,
        max_tokens: options?.maxTokensOverride || cfg.maxTokens || DEFAULT_ANTHROPIC_MAX_TOKENS,
        messages: outMessages,
      };
      if (typeof cfg.temperature === 'number' && Number.isFinite(cfg.temperature)) {
        body.temperature = cfg.temperature;
      }
      if (systemParts.length > 0) {
        body.system = systemParts.join('\n\n');
      }
      return body;
    }

    case 'gemini': {
      const systemParts: string[] = [];
      const contents: Array<{ role: 'user' | 'model'; parts: unknown[] }> = [];

      for (const msg of messages) {
        if (msg.role === 'system') {
          const txt = extractTextFromContent(msg.content);
          if (txt) systemParts.push(txt);
          continue;
        }
        const parts: unknown[] = [];
        if (typeof msg.content === 'string') {
          if (msg.content) parts.push({ text: msg.content });
        } else {
          for (const part of msg.content) {
            if (part.type === 'text' && part.text) {
              parts.push({ text: part.text });
            } else if (part.type === 'image_url' && part.image_url?.url) {
              const parsed = parseDataUrl(part.image_url.url);
              if (parsed) {
                parts.push({
                  inlineData: { mimeType: parsed.mimeType, data: parsed.data },
                });
              } else {
                parts.push({ fileData: { fileUri: part.image_url.url } });
              }
            }
          }
        }
        if (parts.length > 0) {
          contents.push({ role: msg.role === 'assistant' ? 'model' : 'user', parts });
        }
      }

      const body: Record<string, unknown> = { contents };
      if (systemParts.length > 0) {
        body.systemInstruction = { parts: [{ text: systemParts.join('\n\n') }] };
      }
      const generationConfig: Record<string, unknown> = {};
      if (typeof cfg.temperature === 'number' && Number.isFinite(cfg.temperature)) {
        generationConfig.temperature = cfg.temperature;
      }
      const maxOut = options?.maxTokensOverride || cfg.maxTokens;
      if (maxOut && maxOut > 0) {
        generationConfig.maxOutputTokens = maxOut;
      }
      if (Object.keys(generationConfig).length > 0) {
        body.generationConfig = generationConfig;
      }
      return body;
    }

    case 'openai_responses': {
      const systemParts: string[] = [];
      const inputItems: unknown[] = [];

      for (const msg of messages) {
        if (msg.role === 'system') {
          const txt = extractTextFromContent(msg.content);
          if (txt) systemParts.push(txt);
          continue;
        }
        if (typeof msg.content === 'string') {
          inputItems.push({ role: msg.role, content: msg.content });
        } else {
          const parts: unknown[] = [];
          for (const part of msg.content) {
            if (part.type === 'text' && part.text) {
              parts.push({ type: msg.role === 'assistant' ? 'output_text' : 'input_text', text: part.text });
            } else if (part.type === 'image_url' && part.image_url?.url) {
              parts.push({ type: 'input_image', image_url: part.image_url.url });
            }
          }
          if (parts.length > 0) {
            inputItems.push({ role: msg.role, content: parts });
          }
        }
      }

      const body: Record<string, unknown> = {
        model: activeModel,
        input: inputItems,
      };
      if (systemParts.length > 0) {
        body.instructions = systemParts.join('\n\n');
      }
      if (cfg.reasoningEffort && ['low', 'medium', 'high'].includes(cfg.reasoningEffort)) {
        body.reasoning = { effort: cfg.reasoningEffort };
      } else if (typeof cfg.temperature === 'number' && Number.isFinite(cfg.temperature)) {
        body.temperature = cfg.temperature;
      }
      const maxOut = options?.maxTokensOverride || cfg.maxTokens;
      if (maxOut && maxOut > 0) {
        body.max_output_tokens = maxOut;
      }
      return body;
    }

    case 'ollama_native': {
      const ollamaMessages: unknown[] = [];
      for (const msg of messages) {
        if (typeof msg.content === 'string') {
          ollamaMessages.push({ role: msg.role, content: msg.content });
        } else {
          const textParts: string[] = [];
          const images: string[] = [];
          for (const part of msg.content) {
            if (part.type === 'text' && part.text) {
              textParts.push(part.text);
            } else if (part.type === 'image_url' && part.image_url?.url) {
              const parsed = parseDataUrl(part.image_url.url);
              if (parsed) images.push(parsed.data);
            }
          }
          const item: Record<string, unknown> = { role: msg.role, content: textParts.join('\n') };
          if (images.length > 0) item.images = images;
          ollamaMessages.push(item);
        }
      }

      const numCtx = Math.max(2048, Number(cfg.ollamaNumCtx) || DEFAULT_OLLAMA_NUM_CTX);
      const ollamaOptions: Record<string, unknown> = {
        temperature: cfg.temperature ?? 0.7,
        num_ctx: numCtx,
      };
      if (options?.maxTokensOverride) {
        ollamaOptions.num_predict = options.maxTokensOverride;
      }
      return {
        model: activeModel,
        messages: ollamaMessages,
        stream: false,
        options: ollamaOptions,
      };
    }

    case 'azure_openai':
    case 'openai':
    default: {
      const body: Record<string, unknown> = {
        model: activeModel,
        messages,
      };
      if (typeof cfg.temperature === 'number' && Number.isFinite(cfg.temperature)) {
        body.temperature = cfg.temperature;
      }
      const maxOut = options?.maxTokensOverride || cfg.maxTokens;
      if (maxOut && maxOut > 0) {
        body.max_tokens = maxOut;
      }
      return body;
    }
  }
}

export function buildProtocolTestPayload(
  cfg: Partial<AISettings>,
  activeModel: string,
): Record<string, unknown> {
  return buildProtocolChatPayload(
    { ...cfg, temperature: 0 },
    [{ role: 'user', content: 'Reply with OK.' }],
    activeModel,
    { maxTokensOverride: 16 },
  );
}

export interface NormalizedAIResponse {
  model: string;
  content: string;
}

export function normalizeProtocolResponse(
  protocol: AIProviderProtocol,
  data: unknown,
  fallbackModel = '',
): NormalizedAIResponse {
  if (!data || typeof data !== 'object') {
    return { model: fallbackModel, content: '' };
  }
  const obj = data as Record<string, unknown>;

  switch (protocol) {
    case 'anthropic': {
      const blocks = Array.isArray(obj.content) ? obj.content : [];
      const texts = blocks
        .map((b) => {
          const rec = b as Record<string, unknown>;
          return rec?.type === 'text' && typeof rec.text === 'string' ? rec.text : '';
        })
        .filter(Boolean);
      return {
        model: String(obj.model || fallbackModel),
        content: texts.join('\n').trim(),
      };
    }

    case 'gemini': {
      const candidates = Array.isArray(obj.candidates) ? obj.candidates : [];
      const first = candidates[0] as Record<string, unknown> | undefined;
      const contentObj = first?.content as Record<string, unknown> | undefined;
      const parts = Array.isArray(contentObj?.parts) ? contentObj.parts : [];
      const texts = parts
        .map((p) => {
          const rec = p as Record<string, unknown>;
          return typeof rec?.text === 'string' && !rec.thought ? rec.text : '';
        })
        .filter(Boolean);
      return {
        model: String(obj.modelVersion || fallbackModel),
        content: texts.join('\n').trim(),
      };
    }

    case 'openai_responses': {
      if (typeof obj.output_text === 'string' && obj.output_text.trim()) {
        return {
          model: String(obj.model || fallbackModel),
          content: obj.output_text.trim(),
        };
      }
      const output = Array.isArray(obj.output) ? obj.output : [];
      const texts: string[] = [];
      for (const item of output) {
        const rec = item as Record<string, unknown>;
        if (rec?.type === 'message' && Array.isArray(rec.content)) {
          for (const part of rec.content) {
            const p = part as Record<string, unknown>;
            if ((p?.type === 'output_text' || p?.type === 'text') && typeof p.text === 'string') {
              texts.push(p.text);
            }
          }
        }
      }
      return {
        model: String(obj.model || fallbackModel),
        content: texts.join('\n').trim(),
      };
    }

    case 'ollama_native': {
      const msg = obj.message as Record<string, unknown> | undefined;
      return {
        model: String(obj.model || fallbackModel),
        content: typeof msg?.content === 'string' ? msg.content.trim() : '',
      };
    }

    case 'azure_openai':
    case 'openai':
    default: {
      const choices = Array.isArray(obj.choices) ? obj.choices : [];
      const first = choices[0] as Record<string, unknown> | undefined;
      const msg = first?.message as Record<string, unknown> | undefined;
      let content = '';
      if (typeof msg?.content === 'string') {
        content = msg.content.trim();
      } else if (Array.isArray(msg?.content)) {
        content = msg.content
          .map((p) => {
            const rec = p as Record<string, unknown>;
            return typeof rec?.text === 'string' ? rec.text : '';
          })
          .filter(Boolean)
          .join('\n')
          .trim();
      }
      return {
        model: String(obj.model || fallbackModel),
        content,
      };
    }
  }
}
