// Conversa com os provedores de IA pela chave de API do usuário.
// Claude e OpenAI pelos SDKs oficiais; Gemini pela API REST (o SDK do Google traz
// google-auth-library e protobuf, pesados demais para o que usamos aqui).
// A rede passa pelo `fetch` recebido (no app: net.fetch do Chromium, com o DNS seguro).
// Os SDKs só carregam na primeira conversa: somam ~0,85 MB que todo início do Apollo
// avaliaria mesmo sem usar a IA. Os tipos vêm de `import type` (somem do build).
import type Anthropic from '@anthropic-ai/sdk';
import type OpenAI from 'openai';
import type { AiAttachment, AiMessage, AiModelOption, AiProvider } from '../../shared/ai';

export interface ProviderDeps {
  fetch: typeof globalThis.fetch;
  /** Endereço alternativo da API (só testes). */
  baseUrl?: string;
}

export interface ChatRequest {
  provider: AiProvider;
  apiKey: string;
  model: string;
  system: string;
  messages: AiMessage[];
  signal: AbortSignal;
  onText: (delta: string) => void;
}

/** Como a resposta terminou: normal, cortada pelo limite, ou recusada pelo provedor. */
export type ChatEnd = 'done' | 'truncated' | 'refused';

export class AiError extends Error {
  constructor(message: string, readonly kind: 'auth' | 'quota' | 'network' | 'model' | 'other') { super(message); }
}

let anthropicSdk: typeof Anthropic | null = null;
let openaiSdk: typeof OpenAI | null = null;

async function loadAnthropic(): Promise<typeof Anthropic> {
  return anthropicSdk ??= (await import('@anthropic-ai/sdk')).default;
}

async function loadOpenai(): Promise<typeof OpenAI> {
  return openaiSdk ??= (await import('openai')).default;
}

/** Se algum SDK já foi carregado (só para testes). */
export function sdkLoaded(): { anthropic: boolean; openai: boolean } {
  return { anthropic: anthropicSdk !== null, openai: openaiSdk !== null };
}

const MAX_TOKENS = 32_000;
const GEMINI_BASE = 'https://generativelanguage.googleapis.com';

/** Texto que acompanha o anexo (página e seleção entram como texto marcado, a imagem vai à parte). */
export function attachmentText(a: AiAttachment): string | null {
  if (a.kind === 'page') return `<pagina titulo=${JSON.stringify(a.title)} endereco=${JSON.stringify(a.url)}>\n${a.text}\n</pagina>`;
  if (a.kind === 'selection') return `<trecho_selecionado endereco=${JSON.stringify(a.url)}>\n${a.text}\n</trecho_selecionado>`;
  return null;
}

function userText(m: AiMessage): string {
  const parts = (m.attachments ?? []).map(attachmentText).filter((t): t is string => t !== null);
  return [...parts, m.text].filter(Boolean).join('\n\n');
}

const images = (m: AiMessage) => (m.attachments ?? []).filter((a): a is Extract<AiAttachment, { kind: 'image' }> => a.kind === 'image');

// ------------------------------------------------------------ Claude

/** Modelos em que a troca automática de modelo, se o pedido for recusado, está disponível. */
const CLAUDE_FALLBACK = /^claude-(fable-5-[12]|opus-5-5|opus-5|sonnet-5-5)$/;

export function claudeMessages(messages: AiMessage[]): Anthropic.MessageParam[] {
  return messages.map((m) => m.role === 'assistant'
    ? { role: 'assistant', content: m.text }
    : { role: 'user', content: [
      ...images(m).map((i): Anthropic.ImageBlockParam => ({ type: 'image', source: { type: 'base64', media_type: i.mime, data: i.base64 } })),
      { type: 'text', text: userText(m) || '(imagem)' },
    ] });
}

async function claudeChat(req: ChatRequest, deps: ProviderDeps): Promise<ChatEnd> {
  const Sdk = await loadAnthropic();
  const client = new Sdk({ apiKey: req.apiKey, fetch: deps.fetch, baseURL: deps.baseUrl, maxRetries: 2 });
  const params = { model: req.model, max_tokens: MAX_TOKENS, system: req.system, messages: claudeMessages(req.messages) };
  const stream = CLAUDE_FALLBACK.test(req.model)
    ? client.beta.messages.stream({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }, { signal: req.signal })
    : client.messages.stream(params, { signal: req.signal });
  for await (const ev of stream) {
    if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') req.onText(ev.delta.text);
  }
  const final = await stream.finalMessage();
  if (final.stop_reason === 'refusal') return 'refused';
  return final.stop_reason === 'max_tokens' ? 'truncated' : 'done';
}

async function claudeModels(apiKey: string, deps: ProviderDeps): Promise<AiModelOption[]> {
  const Sdk = await loadAnthropic();
  const client = new Sdk({ apiKey, fetch: deps.fetch, baseURL: deps.baseUrl, maxRetries: 1 });
  const out: AiModelOption[] = [];
  for await (const m of client.models.list({ limit: 100 })) out.push({ provider: 'anthropic', id: m.id, label: m.display_name || m.id });
  return out;
}

// ------------------------------------------------------------ OpenAI

export function openaiInput(messages: AiMessage[]): OpenAI.Responses.ResponseInput {
  return messages.map((m): OpenAI.Responses.ResponseInputItem => m.role === 'assistant'
    ? { role: 'assistant', content: m.text }
    : { role: 'user', content: [
      { type: 'input_text', text: userText(m) || '(imagem)' },
      ...images(m).map((i): OpenAI.Responses.ResponseInputImage => ({ type: 'input_image', detail: 'auto', image_url: `data:${i.mime};base64,${i.base64}` })),
    ] });
}

async function openaiChat(req: ChatRequest, deps: ProviderDeps): Promise<ChatEnd> {
  const Sdk = await loadOpenai();
  const client = new Sdk({ apiKey: req.apiKey, fetch: deps.fetch, baseURL: deps.baseUrl, maxRetries: 2 });
  const stream = await client.responses.create(
    { model: req.model, instructions: req.system, input: openaiInput(req.messages), stream: true, store: false },
    { signal: req.signal });
  let end: ChatEnd = 'done';
  for await (const ev of stream) {
    if (ev.type === 'response.output_text.delta') req.onText(ev.delta);
    else if (ev.type === 'response.refusal.delta') { req.onText(ev.delta); end = 'refused'; }
    else if (ev.type === 'response.incomplete') end = 'truncated';
    else if (ev.type === 'response.failed') throw new AiError(ev.response.error?.message ?? 'A OpenAI não conseguiu responder.', 'other');
    else if (ev.type === 'error') throw new AiError(ev.message, 'other');
  }
  return end;
}

/** Só modelos de conversa (a lista da OpenAI traz também áudio, imagem, embeddings…). */
export function openaiChatModel(id: string): boolean {
  return /^(gpt-|o\d|chatgpt-)/.test(id) && !/(audio|realtime|transcribe|tts|image|embedding|moderation|search|instruct)/.test(id);
}

async function openaiModels(apiKey: string, deps: ProviderDeps): Promise<AiModelOption[]> {
  const Sdk = await loadOpenai();
  const client = new Sdk({ apiKey, fetch: deps.fetch, baseURL: deps.baseUrl, maxRetries: 1 });
  const all: { id: string; created: number }[] = [];
  for await (const m of client.models.list()) all.push({ id: m.id, created: m.created });
  return all.filter((m) => openaiChatModel(m.id)).sort((a, b) => b.created - a.created)
    .map((m) => ({ provider: 'openai', id: m.id, label: m.id }));
}

// ------------------------------------------------------------ Gemini (REST)

export function geminiBody(system: string, messages: AiMessage[]): unknown {
  return {
    systemInstruction: { parts: [{ text: system }] },
    contents: messages.map((m) => m.role === 'assistant'
      ? { role: 'model', parts: [{ text: m.text }] }
      : { role: 'user', parts: [
        ...images(m).map((i) => ({ inline_data: { mime_type: i.mime, data: i.base64 } })),
        { text: userText(m) || '(imagem)' },
      ] }),
    generationConfig: { maxOutputTokens: MAX_TOKENS },
  };
}

async function geminiError(res: Response): Promise<never> {
  let msg = `HTTP ${res.status}`;
  try { msg = ((await res.json()) as { error?: { message?: string } }).error?.message ?? msg; } catch { /* corpo não é JSON */ }
  throw httpError(res.status, msg);
}

/** Lê eventos SSE ("data: {...}") de um corpo em streaming. */
export async function* sseData(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (value) buf += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buf.search(/\r?\n\r?\n/)) >= 0) {
      const event = buf.slice(0, i);
      buf = buf.slice(i).replace(/^\r?\n\r?\n/, '');
      const data = event.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n');
      if (data) yield data;
    }
    if (done) break;
  }
  if (buf.trim().startsWith('data:')) yield buf.trim().slice(5).trimStart();
}

async function geminiChat(req: ChatRequest, deps: ProviderDeps): Promise<ChatEnd> {
  const base = deps.baseUrl ?? GEMINI_BASE;
  const res = await deps.fetch(`${base}/v1beta/models/${encodeURIComponent(req.model)}:streamGenerateContent?alt=sse`, {
    method: 'POST', signal: req.signal,
    headers: { 'content-type': 'application/json', 'x-goog-api-key': req.apiKey },
    body: JSON.stringify(geminiBody(req.system, req.messages)),
  });
  if (!res.ok || !res.body) return geminiError(res);
  let end: ChatEnd = 'done';
  for await (const data of sseData(res.body)) {
    const chunk = JSON.parse(data) as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
      promptFeedback?: { blockReason?: string } };
    if (chunk.promptFeedback?.blockReason) end = 'refused';
    const c = chunk.candidates?.[0];
    for (const p of c?.content?.parts ?? []) if (p.text && !p.thought) req.onText(p.text);
    if (c?.finishReason === 'MAX_TOKENS') end = 'truncated';
    else if (c?.finishReason && /SAFETY|PROHIBITED|BLOCKLIST|RECITATION/.test(c.finishReason)) end = 'refused';
  }
  return end;
}

async function geminiModels(apiKey: string, deps: ProviderDeps): Promise<AiModelOption[]> {
  const base = deps.baseUrl ?? GEMINI_BASE;
  const res = await deps.fetch(`${base}/v1beta/models?pageSize=1000`, { headers: { 'x-goog-api-key': apiKey } });
  if (!res.ok) return geminiError(res);
  const data = (await res.json()) as { models?: { name: string; displayName?: string; supportedGenerationMethods?: string[] }[] };
  return (data.models ?? [])
    .filter((m) => m.name.includes('gemini') && m.supportedGenerationMethods?.includes('generateContent'))
    .map((m) => ({ provider: 'gemini' as const, id: m.name.replace(/^models\//, ''), label: m.displayName || m.name }));
}

// ------------------------------------------------------------ comum

function httpError(status: number | undefined, detail: string): AiError {
  if (status === 401 || status === 403) return new AiError('A chave de API foi recusada (inválida, revogada ou sem permissão).', 'auth');
  if (status === 400 && /api key|API_KEY/i.test(detail)) return new AiError('A chave de API foi recusada (inválida, revogada ou sem permissão).', 'auth');
  if (status === 429) return new AiError('Limite de uso do provedor atingido (ou sem créditos na conta). Tente daqui a pouco.', 'quota');
  if (status === 404) return new AiError('Esse modelo não está disponível para a sua chave.', 'model');
  return new AiError(detail ? `O provedor respondeu com erro: ${detail}` : 'O provedor respondeu com erro.', 'other');
}

/** Erros dos SDKs em mensagens para o usuário (aborto vira null: foi o próprio usuário). */
export function friendlyError(err: unknown): AiError | null {
  if (err instanceof AiError) return err;
  // Um erro de SDK só existe se o SDK já carregou (ele nasce dentro dele).
  const A = anthropicSdk, O = openaiSdk;
  const is = (k: 'APIUserAbortError' | 'APIConnectionError' | 'APIError') =>
    (A !== null && err instanceof A[k]) || (O !== null && err instanceof O[k]);
  if (is('APIUserAbortError')) return null;
  if ((err as Error)?.name === 'AbortError') return null;
  if (is('APIConnectionError')) return new AiError('Sem conexão com o provedor. Confira a internet.', 'network');
  if (is('APIError')) return httpError((err as { status?: number }).status, (err as Error).message);
  if (err instanceof TypeError) return new AiError('Sem conexão com o provedor. Confira a internet.', 'network');
  return new AiError(`Erro inesperado: ${(err as Error)?.message ?? String(err)}`, 'other');
}

export function streamChat(req: ChatRequest, deps: ProviderDeps): Promise<ChatEnd> {
  switch (req.provider) {
    case 'anthropic': return claudeChat(req, deps);
    case 'openai': return openaiChat(req, deps);
    case 'gemini': return geminiChat(req, deps);
  }
}

export function listModels(provider: AiProvider, apiKey: string, deps: ProviderDeps): Promise<AiModelOption[]> {
  switch (provider) {
    case 'anthropic': return claudeModels(apiKey, deps);
    case 'openai': return openaiModels(apiKey, deps);
    case 'gemini': return geminiModels(apiKey, deps);
  }
}

/** Modelo sugerido quando o usuário ainda não escolheu: o mais capaz de uso geral de cada provedor. */
export function defaultModel(options: AiModelOption[]): AiModelOption | null {
  const pick = (p: AiProvider, re: RegExp) => options.find((m) => m.provider === p && re.test(m.id));
  return pick('anthropic', /^claude-opus-5-5$/) ?? pick('anthropic', /^claude-opus/) ?? pick('anthropic', /^claude/)
    ?? pick('openai', /^gpt-\d[\d.]*$/) ?? pick('openai', /^gpt-/)
    ?? pick('gemini', /^gemini-[\d.]+-pro$/) ?? pick('gemini', /^gemini-.*-pro/) ?? options[0] ?? null;
}
