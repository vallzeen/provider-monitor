import type { OpenCodeModelConfig } from '../../shared/types.js';

/**
 * Engine auto-konfigurasi model untuk `opencode.json`.
 *
 * Prinsip yang dipilih pengguna:
 * 1. Nilai eksplisit dari pengguna/config lama selalu dipertahankan.
 * 2. Metadata endpoint provider (bila tersedia) dipakai sebelum preset lokal.
 * 3. Preset/heuristic lokal hanya mengisi field yang masih kosong.
 *
 * Engine ini murni sinkron dan tanpa efek samping jaringan: discovery
 * endpoint dilakukan oleh `discoverProviderModels` di file yang sama,
 * sedangkan penggabungan final terjadi di `applyModelAutoConfig`.
 */

export type ModelFamily =
  | 'gemini'
  | 'claude'
  | 'gpt'
  | 'reasoning'
  | 'open-weight'
  | 'default';

export interface DiscoveredModelMetadata {
  /** ID upstream persis seperti dikembalikan provider. */
  id: string;
  name?: string;
  contextLimit?: number;
  outputLimit?: number;
  inputModalities?: string[];
  outputModalities?: string[];
  reasoning?: boolean;
  toolCall?: boolean;
  attachment?: boolean;
}

export interface ModelPreset {
  family: ModelFamily;
  limit: { context: number; output: number };
  modalities: { input: string[]; output: string[] };
  reasoning: boolean;
  toolCall: boolean;
  attachment?: boolean;
}

const GEMINI_TEXT_IMAGE_PDF = ['text', 'image', 'pdf'] as const;
const TEXT_IMAGE = ['text', 'image'] as const;
const TEXT_ONLY = ['text'] as const;

export function stripProviderPrefix(modelId: string): string {
  const trimmed = modelId.trim();
  const slash = trimmed.lastIndexOf('/');
  return (slash >= 0 ? trimmed.slice(slash + 1) : trimmed).toLowerCase();
}

/**
 * Urutan cabang penting: keluarga reasoning dicek sebelum keluarga umum
 * agar `o3`, `deepseek-r1`, dan model `*-thinking` tidak tertelan preset lain.
 */
export function classifyModelFamily(modelId: string): ModelFamily {
  const id = stripProviderPrefix(modelId);

  if (/(^|[-_.])(o1|o3|o4-mini|qwq)([-_.]|$)|deepseek-r1|[-_]thinking($|[-_.])/.test(id)) {
    return 'reasoning';
  }
  if (id.startsWith('gemini-') || id.includes('gemini')) return 'gemini';
  if (id.includes('claude')) return 'claude';
  if (/^gpt-/.test(id) || id.includes('chatgpt')) return 'gpt';
  if (
    id.startsWith('deepseek-') ||
    id.startsWith('qwen') ||
    id.startsWith('llama') ||
    id.startsWith('gemma') ||
    id.startsWith('mistral') ||
    id.startsWith('mixtral')
  ) {
    return 'open-weight';
  }
  return 'default';
}

function geminiPreset(id: string): ModelPreset {
  const isPro = /pro($|[-_.])/.test(id);
  const isGemini4 = id.startsWith('gemini-4');
  const isGemini3 = id.startsWith('gemini-3');
  const isGemini25 = id.startsWith('gemini-2.5');
  const context = isPro ? 2000000 : isGemini4 || isGemini3 || isGemini25 ? 1048576 : 1048576;
  return {
    family: 'gemini',
    limit: { context, output: 65536 },
    modalities: { input: [...GEMINI_TEXT_IMAGE_PDF], output: [...TEXT_ONLY] },
    reasoning: true,
    toolCall: true,
    attachment: true
  };
}

function claudePreset(id: string): ModelPreset {
  const isHaiku = id.includes('haiku');
  return {
    family: 'claude',
    limit: { context: 200000, output: isHaiku ? 16384 : 64000 },
    modalities: { input: [...TEXT_IMAGE], output: [...TEXT_ONLY] },
    reasoning: true,
    toolCall: true,
    attachment: true
  };
}

function gptPreset(id: string): ModelPreset {
  if (id.startsWith('gpt-4.1')) {
    return {
      family: 'gpt',
      limit: { context: 1000000, output: 32768 },
      modalities: { input: [...TEXT_IMAGE], output: [...TEXT_ONLY] },
      reasoning: false,
      toolCall: true,
      attachment: true
    };
  }
  if (id.startsWith('gpt-5')) {
    return {
      family: 'gpt',
      limit: { context: 400000, output: 32768 },
      modalities: { input: [...TEXT_IMAGE], output: [...TEXT_ONLY] },
      reasoning: true,
      toolCall: true,
      attachment: true
    };
  }
  if (id.startsWith('gpt-4o')) {
    return {
      family: 'gpt',
      limit: { context: 128000, output: 16384 },
      modalities: { input: [...TEXT_IMAGE], output: [...TEXT_ONLY] },
      reasoning: false,
      toolCall: true,
      attachment: true
    };
  }
  return {
    family: 'gpt',
    limit: { context: 128000, output: 16384 },
    modalities: { input: [...TEXT_IMAGE], output: [...TEXT_ONLY] },
    reasoning: false,
    toolCall: true,
    attachment: true
  };
}

function reasoningPreset(id: string): ModelPreset {
  if (id.startsWith('deepseek-r1')) {
    return {
      family: 'reasoning',
      limit: { context: 128000, output: 65536 },
      modalities: { input: [...TEXT_ONLY], output: [...TEXT_ONLY] },
      reasoning: true,
      toolCall: true
    };
  }
  if (id.startsWith('o1') || id.startsWith('o3') || id.startsWith('o4-mini')) {
    return {
      family: 'reasoning',
      limit: { context: 200000, output: 100000 },
      modalities: { input: [...TEXT_IMAGE], output: [...TEXT_ONLY] },
      reasoning: true,
      toolCall: true,
      attachment: true
    };
  }
  return {
    family: 'reasoning',
    limit: { context: 128000, output: 32768 },
    modalities: { input: [...TEXT_ONLY], output: [...TEXT_ONLY] },
    reasoning: true,
    toolCall: true
  };
}

function openWeightPreset(id: string): ModelPreset {
  const isVisionVariant =
    id.includes('vl') || id.includes('vision') || id.startsWith('llama-3.2-11b') || id.startsWith('llama-3.2-90b');
  const isQwen3 = id.startsWith('qwen3') || id.includes('qwen-3');
  return {
    family: 'open-weight',
    limit: { context: 128000, output: 16384 },
    modalities: {
      input: isVisionVariant ? [...TEXT_IMAGE] : [...TEXT_ONLY],
      output: [...TEXT_ONLY]
    },
    reasoning: isQwen3,
    toolCall: true,
    attachment: isVisionVariant
  };
}

/** Preset lokal berdasarkan ID upstream (bukan alias tampilan). */
export function getModelPreset(modelId: string): ModelPreset {
  const id = stripProviderPrefix(modelId);
  switch (classifyModelFamily(id)) {
    case 'gemini':
      return geminiPreset(id);
    case 'claude':
      return claudePreset(id);
    case 'gpt':
      return gptPreset(id);
    case 'reasoning':
      return reasoningPreset(id);
    case 'open-weight':
      return openWeightPreset(id);
    default:
      return {
        family: 'default',
        limit: { context: 128000, output: 8192 },
        modalities: { input: [...TEXT_ONLY], output: [...TEXT_ONLY] },
        reasoning: false,
        toolCall: true
      };
  }
}

function positiveFinite(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return Math.round(value);
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value.replace(/[,\s]/g, ''));
    if (Number.isFinite(parsed) && parsed > 0) return Math.round(parsed);
  }
  return undefined;
}

function stringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const items = value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  return items.length > 0 ? Array.from(new Set(items)) : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Petakan satu entri mentah dari endpoint `/models` (OpenAI-compatible
 * maupun Google Gemini) menjadi metadata terstruktur. Mengembalikan
 * `undefined` bila entri tidak memiliki ID yang dapat dipakai.
 */
export function normalizeDiscoveredModel(raw: unknown): DiscoveredModelMetadata | undefined {
  if (!isRecord(raw)) return undefined;

  const rawId =
    (typeof raw.id === 'string' && raw.id) ||
    (typeof raw.name === 'string' && raw.name.replace(/^models\//, '')) ||
    (typeof raw.modelId === 'string' && raw.modelId) ||
    undefined;
  if (!rawId || !rawId.trim()) return undefined;

  const id = rawId.trim().replace(/^models\//, '');
  const displayName =
    (typeof raw.displayName === 'string' && raw.displayName) ||
    (typeof raw.name === 'string' && !raw.name.includes('/') ? raw.name : undefined) ||
    undefined;

  const contextLimit =
    positiveFinite(raw.context_length) ??
    positiveFinite(raw.contextLength) ??
    positiveFinite(raw.max_context_length) ??
    positiveFinite(raw.input_token_limit) ??
    positiveFinite(raw.inputTokenLimit) ??
    positiveFinite(raw.context_window) ??
    positiveFinite(isRecord(raw.limit) ? raw.limit.context : undefined);

  const outputLimit =
    positiveFinite(raw.max_output_tokens) ??
    positiveFinite(raw.maxOutputTokens) ??
    positiveFinite(raw.max_tokens) ??
    positiveFinite(raw.output_token_limit) ??
    positiveFinite(raw.outputTokenLimit) ??
    positiveFinite(isRecord(raw.limit) ? raw.limit.output : undefined);

  // Google Gemini: inputContentTypes/outputContentTypes berisi MIME type.
  const geminiInput = stringArray(raw.inputContentTypes);
  const geminiOutput = stringArray(raw.outputContentTypes);
  const mimeToModality = (mimes: string[] | undefined): string[] | undefined => {
    if (!mimes) return undefined;
    const out = new Set<string>();
    for (const mime of mimes) {
      if (mime.startsWith('image/')) out.add('image');
      else if (mime.startsWith('audio/')) out.add('audio');
      else if (mime.startsWith('video/')) out.add('video');
      else if (mime.includes('pdf')) out.add('pdf');
      else if (mime.startsWith('text/')) out.add('text');
    }
    return out.size > 0 ? Array.from(out) : undefined;
  };

  const archInput = stringArray(isRecord(raw.architecture) ? raw.architecture.modality : undefined);
  const methods = stringArray(raw.supported_generation_methods);
  const capabilities = isRecord(raw.capabilities) ? raw.capabilities : undefined;

  const inputModalities =
    mimeToModality(geminiInput) ??
    stringArray(isRecord(raw.modalities) ? raw.modalities.input : undefined) ??
    archInput;
  const outputModalities =
    mimeToModality(geminiOutput) ??
    stringArray(isRecord(raw.modalities) ? raw.modalities.output : undefined) ??
    (methods?.includes('generatecontent') || methods?.includes('generate_content') || methods?.includes('chat')
      ? (['text'] as string[])
      : undefined);

  const reasoning =
    typeof raw.reasoning === 'boolean'
      ? raw.reasoning
      : typeof capabilities?.reasoning === 'boolean'
        ? capabilities.reasoning
        : undefined;
  const toolCall =
    typeof raw.tool_call === 'boolean'
      ? raw.tool_call
      : typeof raw.toolCall === 'boolean'
        ? raw.toolCall
        : typeof capabilities?.tool_call === 'boolean'
          ? capabilities.tool_call
          : methods?.some((method) => method.includes('function') || method.includes('tool') || method.includes('chat'))
            ? true
            : undefined;
  const attachment =
    typeof raw.attachment === 'boolean'
      ? raw.attachment
      : inputModalities?.some((modality) => modality !== 'text')
        ? true
        : undefined;

  return {
    id,
    ...(displayName ? { name: displayName } : {}),
    ...(contextLimit ? { contextLimit } : {}),
    ...(outputLimit ? { outputLimit } : {}),
    ...(inputModalities ? { inputModalities } : {}),
    ...(outputModalities ? { outputModalities } : {}),
    ...(reasoning !== undefined ? { reasoning } : {}),
    ...(toolCall !== undefined ? { toolCall } : {}),
    ...(attachment !== undefined ? { attachment } : {})
  };
}

/** Ekstrak daftar model dari body `/models` (format `data[]` maupun `models[]`). */
export function extractDiscoveredModels(body: unknown): DiscoveredModelMetadata[] {
  if (!isRecord(body)) return [];
  const list = Array.isArray(body.data)
    ? body.data
    : Array.isArray(body.models)
      ? body.models
      : Array.isArray(body)
        ? (body as unknown[])
        : [];
  const byId = new Map<string, DiscoveredModelMetadata>();
  for (const entry of list) {
    const normalized = normalizeDiscoveredModel(entry);
    if (normalized && !byId.has(normalized.id)) byId.set(normalized.id, normalized);
  }
  return Array.from(byId.values());
}

/**
 * Terapkan auto-config ke satu model.
 *
 * Prioritas per field: nilai eksplisit config > metadata endpoint > preset.
 * Field lain yang tidak diketahui engine (cost, options, headers, dsb.)
 * dipertahankan apa adanya.
 */
export function applyModelAutoConfig(
  key: string,
  model: OpenCodeModelConfig,
  discovered?: DiscoveredModelMetadata
): OpenCodeModelConfig {
  const upstreamId =
    (typeof model.modelID === 'string' && model.modelID.trim()) ||
    (typeof model.id === 'string' && model.id.trim()) ||
    key;
  const preset = getModelPreset(upstreamId);

  const hasContext = positiveFinite(model.limit?.context) !== undefined;
  const hasOutput = positiveFinite(model.limit?.output) !== undefined;
  const context =
    positiveFinite(model.limit?.context) ?? discovered?.contextLimit ?? preset.limit.context;
  const output =
    positiveFinite(model.limit?.output) ?? discovered?.outputLimit ?? preset.limit.output;

  const explicitInput = stringArray(model.modalities?.input);
  const explicitOutput = stringArray(model.modalities?.output);
  const inputModalities = explicitInput ?? discovered?.inputModalities ?? preset.modalities.input;
  const outputModalities =
    explicitOutput ?? discovered?.outputModalities ?? preset.modalities.output;

  const reasoning =
    typeof model.reasoning === 'boolean'
      ? model.reasoning
      : discovered?.reasoning !== undefined
        ? discovered.reasoning
        : preset.reasoning;
  const toolCall =
    typeof model.tool_call === 'boolean'
      ? model.tool_call
      : discovered?.toolCall !== undefined
        ? discovered.toolCall
        : preset.toolCall;
  const attachment =
    typeof model.attachment === 'boolean'
      ? model.attachment
      : discovered?.attachment !== undefined
        ? discovered.attachment
        : preset.attachment;

  const result: OpenCodeModelConfig = { ...model };
  delete result.id;
  result.name =
    (typeof model.name === 'string' && model.name.trim()) ||
    discovered?.name ||
    key;
  result.modelID = upstreamId;
  result.limit = hasContext && hasOutput ? { ...model.limit } : { context, output };
  if (!hasContext || !hasOutput) {
    result.limit = {
      ...(typeof model.limit?.context === 'number' ? { context: model.limit.context } : {}),
      ...(typeof model.limit?.output === 'number' ? { output: model.limit.output } : {}),
      context,
      output
    };
  }
  result.modalities = { input: inputModalities, output: outputModalities };
  result.reasoning = reasoning;
  result.tool_call = toolCall;
  if (attachment !== undefined) result.attachment = attachment;
  return result;
}

/** Terapkan auto-config ke seluruh record model sebuah provider. */
export function applyAutoConfigToModels(
  models: Record<string, OpenCodeModelConfig>,
  discoveredByUpstreamId?: Map<string, DiscoveredModelMetadata>
): Record<string, OpenCodeModelConfig> {
  const result: Record<string, OpenCodeModelConfig> = {};
  for (const [key, rawModel] of Object.entries(models)) {
    const model = isRecord(rawModel) ? (rawModel as OpenCodeModelConfig) : {};
    const upstreamId =
      (typeof model.modelID === 'string' && model.modelID.trim()) ||
      (typeof model.id === 'string' && model.id.trim()) ||
      key;
    const bareId = upstreamId.includes('/') ? upstreamId.slice(upstreamId.lastIndexOf('/') + 1) : upstreamId;
    const discovered =
      discoveredByUpstreamId?.get(upstreamId) ?? discoveredByUpstreamId?.get(bareId);
    result[key] = applyModelAutoConfig(key, model, discovered);
  }
  return result;
}

export interface DiscoverModelsOptions {
  baseURL: string;
  apiKey?: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export interface DiscoverModelsResult {
  models: DiscoveredModelMetadata[];
  /** Daftar ID upstream persis seperti dikembalikan provider. */
  ids: string[];
  /** true bila endpoint mengembalikan metadata tambahan di luar ID. */
  hasMetadata: boolean;
}

/**
 * Panggil `${baseURL}/models` (OpenAI-compatible) atau, untuk host Google
 * Gemini, `${origin}/v1beta/models?key=...` dan ekstrak metadata-nya.
 * Kegagalan jaringan/non-2xx mengembalikan daftar kosong; pemanggil tetap
 * dapat melanjutkan dengan preset lokal.
 */
export async function discoverProviderModels(
  options: DiscoverModelsOptions
): Promise<DiscoverModelsResult> {
  const empty: DiscoverModelsResult = { models: [], ids: [], hasMetadata: false };
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 15000;

  let base = options.baseURL?.trim().replace(/\/+$/, '') ?? '';
  if (!base) return empty;
  try {
    const parsed = new URL(/^https?:\/\//i.test(base) ? base : `https://${base}`);
    base = parsed.toString().replace(/\/+$/, '');
  } catch {
    return empty;
  }

  const isGoogleHost = /(^|\.)googleapis\.com$/i.test(new URL(base).hostname);
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
  let url: string;
  if (isGoogleHost && options.apiKey) {
    const origin = new URL(base).origin;
    url = `${origin}/v1beta/models?key=${encodeURIComponent(options.apiKey)}`;
  } else {
    url = `${base}/models`;
    if (options.apiKey) headers.Authorization = `Bearer ${options.apiKey}`;
    else if (headers['x-goog-api-key'] === undefined && options.apiKey) {
      headers['x-goog-api-key'] = options.apiKey;
    }
  }

  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: 'GET',
      headers,
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs)
    });
  } catch {
    return empty;
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    return empty;
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return empty;
  }
  const models = extractDiscoveredModels(body);
  const hasMetadata = models.some(
    (model) =>
      model.contextLimit !== undefined ||
      model.outputLimit !== undefined ||
      model.inputModalities !== undefined ||
      model.outputModalities !== undefined ||
      model.reasoning !== undefined ||
      model.toolCall !== undefined
  );
  return { models, ids: models.map((model) => model.id), hasMetadata };
}
