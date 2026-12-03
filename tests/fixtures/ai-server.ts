// Servidor falso dos provedores de IA (Anthropic, OpenAI e Gemini), para testes sem internet
// e sem chave de verdade. Responde em streaming (SSE) com "Recebi: <última mensagem>".
import http from 'node:http';

export interface AiRequestLog { provider: 'anthropic' | 'openai' | 'gemini'; path: string; key: string; body: any; headers: http.IncomingHttpHeaders }

export interface AiServer {
  url: string;
  requests: AiRequestLog[];
  /** Próxima resposta: texto, recusa, erro HTTP (até trocar) ou lenta (para testar "Parar"). */
  next: { kind: 'text'; text?: string } | { kind: 'refusal' } | { kind: 'error'; status: number } | { kind: 'slow' };
  validKey: string;
  close(): Promise<void>;
}

const sse = (res: http.ServerResponse) => res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
const event = (res: http.ServerResponse, type: string | null, data: unknown) =>
  res.write(`${type ? `event: ${type}\n` : ''}data: ${JSON.stringify(data)}\n\n`);

function lastUserText(provider: AiRequestLog['provider'], body: any): string {
  if (provider === 'anthropic') {
    const m = body.messages.at(-1);
    const parts = Array.isArray(m.content) ? m.content : [{ type: 'text', text: m.content }];
    return parts.filter((p: any) => p.type === 'text').map((p: any) => p.text).join(' ');
  }
  if (provider === 'openai') {
    const m = body.input.at(-1);
    return (Array.isArray(m.content) ? m.content : [{ type: 'input_text', text: m.content }])
      .filter((p: any) => p.type === 'input_text').map((p: any) => p.text).join(' ');
  }
  return body.contents.at(-1).parts.filter((p: any) => p.text).map((p: any) => p.text).join(' ');
}

/** Só a pergunta (sem os anexos marcados), para as respostas ficarem curtas. */
const question = (t: string) => t.replace(/<(pagina|trecho_selecionado)[^>]*>[\s\S]*?<\/\1>\s*/g, '').trim();

export async function startAiServer(): Promise<AiServer> {
  const server: AiServer = { url: '', requests: [], next: { kind: 'text' }, validKey: 'chave-boa', close: async () => {} };
  const srv = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const url = new URL(req.url ?? '/', 'http://x');
      const provider: AiRequestLog['provider'] = url.pathname.startsWith('/v1beta') ? 'gemini'
        : req.headers['anthropic-version'] !== undefined ? 'anthropic' : 'openai';
      const key = String(req.headers['x-api-key'] ?? req.headers['x-goog-api-key'] ?? (req.headers.authorization ?? '').replace(/^Bearer /, ''));
      const body = raw ? JSON.parse(raw) : null;
      server.requests.push({ provider, path: url.pathname, key, body, headers: req.headers });
      const json = (status: number, data: unknown) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };

      if (key !== server.validKey) {
        return provider === 'anthropic' ? json(401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } })
          : provider === 'openai' ? json(401, { error: { message: 'Incorrect API key provided', type: 'invalid_request_error', code: 'invalid_api_key' } })
            : json(400, { error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT' } });
      }

      // Listas de modelos
      if (req.method === 'GET') {
        if (provider === 'anthropic') {
          return json(200, { data: [
            { type: 'model', id: 'claude-opus-5-5', display_name: 'Claude Opus 5.5', created_at: '2026-10-01T00:00:00Z' },
            { type: 'model', id: 'claude-haiku-5-5', display_name: 'Claude Haiku 5.5', created_at: '2026-10-01T00:00:00Z' },
          ], has_more: false, first_id: 'claude-opus-5-5', last_id: 'claude-haiku-5-5' });
        }
        if (provider === 'openai') {
          return json(200, { object: 'list', data: [
            { id: 'gpt-5.5', object: 'model', created: 200, owned_by: 'openai' },
            { id: 'text-embedding-3-small', object: 'model', created: 300, owned_by: 'openai' },
            { id: 'gpt-4o-audio-preview', object: 'model', created: 250, owned_by: 'openai' },
          ] });
        }
        return json(200, { models: [
          { name: 'models/gemini-3.0-pro', displayName: 'Gemini 3 Pro', supportedGenerationMethods: ['generateContent', 'countTokens'] },
          { name: 'models/text-embedding-004', displayName: 'Embedding', supportedGenerationMethods: ['embedContent'] },
        ] });
      }

      const next = server.next;
      if (next.kind !== 'error') server.next = { kind: 'text' }; // erro continua (o SDK tenta de novo)
      if (next.kind === 'error') {
        return json(next.status, provider === 'anthropic'
          ? { type: 'error', error: { type: next.status === 429 ? 'rate_limit_error' : 'api_error', message: 'falha de teste' } }
          : { error: { message: 'falha de teste' } });
      }
      const text = next.kind === 'text' ? next.text ?? `Recebi: ${question(lastUserText(provider, body))}` : 'Não posso ajudar com isso.';
      const pieces = text.match(/.{1,6}/gs) ?? [];
      const delay = next.kind === 'slow' ? 200 : 0;
      sse(res);
      const send = async () => {
        if (provider === 'anthropic') {
          event(res, 'message_start', { type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } });
          event(res, 'content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
          for (const p of pieces) {
            if (res.destroyed) return;
            event(res, 'content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: p } });
            if (delay) await new Promise((r) => setTimeout(r, delay));
          }
          event(res, 'content_block_stop', { type: 'content_block_stop', index: 0 });
          event(res, 'message_delta', { type: 'message_delta', delta: { stop_reason: next.kind === 'refusal' ? 'refusal' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 5 } });
          event(res, 'message_stop', { type: 'message_stop' });
        } else if (provider === 'openai') {
          let seq = 0;
          for (const p of pieces) {
            if (res.destroyed) return;
            event(res, 'response.output_text.delta', { type: next.kind === 'refusal' ? 'response.refusal.delta' : 'response.output_text.delta', delta: p, item_id: 'msg_1', output_index: 0, content_index: 0, sequence_number: seq++ });
            if (delay) await new Promise((r) => setTimeout(r, delay));
          }
          event(res, 'response.completed', { type: 'response.completed', sequence_number: seq, response: { id: 'resp_1', object: 'response', status: 'completed', output: [] } });
        } else {
          for (const p of pieces) {
            if (res.destroyed) return;
            event(res, null, { candidates: [{ content: { role: 'model', parts: [{ text: p }] } }] });
            if (delay) await new Promise((r) => setTimeout(r, delay));
          }
          event(res, null, { candidates: [{ content: { role: 'model', parts: [] }, finishReason: next.kind === 'refusal' ? 'SAFETY' : 'STOP' }] });
        }
        res.end();
      };
      void send();
    });
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
  server.url = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  server.close = () => new Promise((r) => { srv.closeAllConnections(); srv.close(() => r()); });
  return server;
}

/** Variáveis de ambiente que apontam o Apollo para o servidor falso. */
export const aiEnv = (s: AiServer) => ({
  APOLLO_AI_BASE_ANTHROPIC: s.url,
  APOLLO_AI_BASE_OPENAI: `${s.url}/v1`,
  APOLLO_AI_BASE_GEMINI: s.url,
});
