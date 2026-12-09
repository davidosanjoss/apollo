// Painel de IA: provedores (contra um servidor falso), serviço da conversa e validação.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startAiServer, type AiServer } from '../fixtures/ai-server';
import { defaultModel, friendlyError, listModels, openaiChatModel, sdkLoaded, sseData, streamChat, type ProviderDeps } from '../../src/main/ai/providers';
import { AiService, pageTextForAi, PAGE_TEXT_LIMIT } from '../../src/main/ai/service';
import { validAiPageCommand, type AiMessage, type AiProvider } from '../../src/shared/ai';
import { parseCommand } from '../../src/main/ipc';
import type { Cipher } from '../../src/main/session-cookies';

let srv: AiServer;
beforeAll(async () => { srv = await startAiServer(); });
afterAll(async () => { await srv.close(); });
beforeEach(() => { srv.requests.length = 0; srv.next = { kind: 'text' }; });

const deps = (p: AiProvider): ProviderDeps => ({ fetch: globalThis.fetch, baseUrl: p === 'openai' ? `${srv.url}/v1` : srv.url });
const MODEL: Record<AiProvider, string> = { anthropic: 'claude-opus-5-5', openai: 'gpt-5.5', gemini: 'gemini-3.0-pro' };
const PNG = 'iVBORw0KGgo=';

async function chat(provider: AiProvider, messages: AiMessage[], key = srv.validKey, model = MODEL[provider]) {
  let text = '';
  const end = await streamChat({ provider, apiKey: key, model, system: 'SISTEMA', messages, signal: new AbortController().signal, onText: (d) => { text += d; } }, deps(provider));
  return { end, text };
}

const question: AiMessage[] = [{
  role: 'user', text: 'Resuma',
  attachments: [
    { kind: 'page', title: 'Artigo', url: 'https://site.test/a', text: 'conteúdo da página' },
    { kind: 'image', label: 'Captura', mime: 'image/png', base64: PNG },
  ],
}];

describe('provedores', () => {
  // Primeiro teste do arquivo: nada ainda conversou com a IA.
  it('os SDKs só carregam na primeira conversa (não pesam no início do Apollo)', async () => {
    expect(sdkLoaded()).toEqual({ anthropic: false, openai: false });
    expect(friendlyError(new TypeError('fetch failed'))).toMatchObject({ kind: 'network' });
    await chat('gemini', [{ role: 'user', text: 'x' }]);
    expect(sdkLoaded()).toEqual({ anthropic: false, openai: false });
    await chat('anthropic', [{ role: 'user', text: 'x' }]);
    expect(sdkLoaded()).toEqual({ anthropic: true, openai: false });
  });

  for (const provider of ['anthropic', 'openai', 'gemini'] as const) {
    it(`${provider}: resposta em streaming, com o sistema, a página e a imagem no pedido`, async () => {
      const { end, text } = await chat(provider, question);
      expect(end).toBe('done');
      expect(text).toBe('Recebi: Resuma');
      const req = srv.requests.find((r) => r.body)!;
      expect(req.key).toBe(srv.validKey);
      const body = JSON.stringify(req.body);
      expect(body).toContain('SISTEMA');
      expect(body).toContain('<pagina titulo=\\"Artigo\\" endereco=\\"https://site.test/a\\">');
      expect(body).toContain(PNG);
    });

    it(`${provider}: recusa do provedor vira 'refused'`, async () => {
      srv.next = { kind: 'refusal' };
      expect((await chat(provider, [{ role: 'user', text: 'x' }])).end).toBe('refused');
    });

    it(`${provider}: chave errada vira um erro de autenticação legível`, async () => {
      const err = await chat(provider, [{ role: 'user', text: 'x' }], 'chave-ruim').catch((e) => e);
      expect(friendlyError(err)).toMatchObject({ kind: 'auth' });
    });
  }

  it('Claude: imagem no formato base64 e troca automática de modelo pedida em caso de recusa', async () => {
    await chat('anthropic', question);
    const req = srv.requests.find((r) => r.body)!;
    expect(req.body.messages[0].content[0]).toEqual({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: PNG } });
    expect(req.body.fallbacks).toBe('default');
    expect(String(req.headers['anthropic-beta'])).toContain('server-side-fallback-2026-07-01');
    expect(req.body.temperature).toBeUndefined();
  });

  it('Claude: modelo sem troca automática vai pelo endpoint normal', async () => {
    await chat('anthropic', [{ role: 'user', text: 'x' }], srv.validKey, 'claude-haiku-5-5');
    const req = srv.requests.find((r) => r.body)!;
    expect(req.body.fallbacks).toBeUndefined();
    expect(req.headers['anthropic-beta']).toBeUndefined();
  });

  it('OpenAI: não guarda a conversa no servidor (store: false)', async () => {
    await chat('openai', [{ role: 'user', text: 'x' }]);
    expect(srv.requests.find((r) => r.body)!.body.store).toBe(false);
  });

  it('limite de uso (429) vira mensagem de cota', async () => {
    srv.next = { kind: 'error', status: 429 };
    const err = await chat('anthropic', [{ role: 'user', text: 'x' }]).catch((e) => e);
    expect(friendlyError(err)).toMatchObject({ kind: 'quota' });
  });

  it('listas de modelos: só modelos de conversa', async () => {
    expect((await listModels('openai', srv.validKey, deps('openai'))).map((m) => m.id)).toEqual(['gpt-5.5']);
    expect((await listModels('gemini', srv.validKey, deps('gemini'))).map((m) => m.id)).toEqual(['gemini-3.0-pro']);
    const claude = await listModels('anthropic', srv.validKey, deps('anthropic'));
    expect(claude.map((m) => m.label)).toEqual(['Claude Opus 5.5', 'Claude Haiku 5.5']);
    expect(defaultModel([...claude].reverse())?.id).toBe('claude-opus-5-5');
  });

  it('openaiChatModel', () => {
    expect(openaiChatModel('gpt-5.5')).toBe(true);
    expect(openaiChatModel('o4-mini')).toBe(true);
    expect(openaiChatModel('gpt-realtime')).toBe(false);
    expect(openaiChatModel('dall-e-3')).toBe(false);
  });

  it('sseData: eventos partidos em pedaços quaisquer', async () => {
    const enc = new TextEncoder();
    const chunks = ['data: {"a"', ':1}\r\n\r\nda', 'ta: {"b":2}\n\n', 'data: {"c":3}'];
    const body = new ReadableStream<Uint8Array>({ start(c) { for (const x of chunks) c.enqueue(enc.encode(x)); c.close(); } });
    const out: string[] = [];
    for await (const d of sseData(body)) out.push(d);
    expect(out).toEqual(['{"a":1}', '{"b":2}', '{"c":3}']);
  });
});

// ------------------------------------------------------------ serviço

/** Cifra de mentira (inverte e marca), para provar que o banco não guarda a chave em claro. */
const fakeCipher: Cipher = {
  encrypt: async (s) => Buffer.from(`enc:${[...s].reverse().join('')}`),
  decrypt: async (b) => [...b.toString().replace(/^enc:/, '')].reverse().join(''),
};

function service(cipher: Cipher | null = fakeCipher) {
  const kv = new Map<string, string>();
  const storage = { getKv: (k: string) => kv.get(k) ?? null, setKv: (k: string, v: string) => { kv.set(k, v); }, deleteKv: (k: string) => { kv.delete(k); } };
  let changes = 0;
  const svc = new AiService({ storage, cipher, provider: deps, onChange: () => { changes++; } });
  return { svc, kv, storage, changes: () => changes };
}

describe('AiService', () => {
  it('salva a chave cifrada, lista os modelos e escolhe o Opus 5.5', async () => {
    const { svc, kv } = service();
    await svc.setKey('anthropic', `  ${srv.validKey}  `);
    const stored = kv.get('ai.key.anthropic')!;
    expect(Buffer.from(stored, 'base64').toString()).not.toContain(srv.validKey);
    expect(svc.providers().find((p) => p.id === 'anthropic')).toMatchObject({ hasKey: true, models: 2, error: null });
    expect(svc.viewState(true).model).toBe('anthropic:claude-opus-5-5');
    // A chave nunca aparece no que vai para a página do painel.
    expect(JSON.stringify(svc.viewState(true))).not.toContain(srv.validKey);
  });

  it('chave salva é lida de volta ao abrir de novo', async () => {
    const a = service();
    await a.svc.setKey('gemini', srv.validKey);
    const b = new AiService({ storage: a.storage, cipher: fakeCipher, provider: deps, onChange: () => {} });
    await b.load();
    expect(b.viewState(false).configured).toEqual(['gemini']);
    expect(b.viewState(false).model).toBe('gemini:gemini-3.0-pro');
  });

  it('chave recusada fica marcada com o erro', async () => {
    const { svc } = service();
    await svc.setKey('openai', 'chave-ruim');
    expect(svc.providers().find((p) => p.id === 'openai')?.error).toMatch(/recusada/);
  });

  it('sem chaveiro, a chave vale só nesta sessão (nada no banco)', async () => {
    const { svc, kv } = service(null);
    await svc.setKey('anthropic', srv.validKey);
    expect(kv.has('ai.key.anthropic')).toBe(false);
    expect(svc.viewState(true).configured).toEqual(['anthropic']);
  });

  it('conversa: anexos vão junto, a resposta entra no histórico e "nova conversa" apaga', async () => {
    const { svc } = service();
    await svc.setKey('anthropic', srv.validKey);
    svc.attach({ kind: 'selection', url: 'https://x.test', text: 'trecho' }, { kind: 'selection', label: '“trecho”' });
    expect(svc.viewState(true).pending).toHaveLength(1);
    await svc.send('Explique');
    let v = svc.viewState(true);
    expect(v.pending).toHaveLength(0);
    expect(v.messages.map((m) => [m.role, m.text])).toEqual([['user', 'Explique'], ['assistant', 'Recebi: Explique']]);
    expect(v.messages[0].attachments).toEqual([{ kind: 'selection', label: '“trecho”' }]);

    await svc.send('E agora?');
    const last = srv.requests.filter((r) => r.body).at(-1)!;
    expect(last.body.messages.map((m: { role: string }) => m.role)).toEqual(['user', 'assistant', 'user']);
    expect(JSON.stringify(last.body.messages[0])).toContain('<trecho_selecionado');

    svc.newChat();
    v = svc.viewState(true);
    expect(v.messages).toEqual([]);
  });

  it('erro do provedor aparece na conversa e não entra no histórico', async () => {
    const { svc } = service();
    await svc.setKey('anthropic', srv.validKey);
    srv.next = { kind: 'error', status: 429 };
    await svc.send('oi');
    const v = svc.viewState(true);
    expect(v.messages.at(-1)).toMatchObject({ role: 'assistant', error: true });
    srv.next = { kind: 'text' };
    await svc.send('de novo');
    const last = srv.requests.filter((r) => r.body).at(-1)!;
    expect(last.body.messages).toHaveLength(1); // a tentativa que falhou não foi reenviada
  });

  it('"Parar" interrompe e guarda o que já chegou', async () => {
    const { svc } = service();
    await svc.setKey('anthropic', srv.validKey);
    srv.next = { kind: 'slow' };
    const sending = svc.send('Conte uma história longa');
    await new Promise((r) => setTimeout(r, 350));
    expect(svc.streaming).toBe(true);
    svc.stop();
    await sending;
    const v = svc.viewState(true);
    expect(v.streaming).toBe(false);
    expect(v.messages.at(-1)?.text.length).toBeGreaterThan(0);
    expect(v.messages.at(-1)?.error).toBeUndefined();
  });

  it('anexar a página de novo troca a anterior; imagens se acumulam', async () => {
    const { svc } = service();
    const page = (t: string) => svc.attach({ kind: 'page', title: t, url: 'https://x.test', text: '' }, { kind: 'page', label: t });
    const img = () => svc.attach({ kind: 'image', label: 'c', mime: 'image/png', base64: PNG }, { kind: 'image', label: 'c' });
    page('A'); page('B'); img(); img();
    expect(svc.viewState(true).pending.map((p) => p.label)).toEqual(['B', 'c', 'c']);
    svc.removeAttachment(0);
    expect(svc.viewState(true).pending.map((p) => p.kind)).toEqual(['image', 'image']);
  });
});

describe('pageTextForAi', () => {
  it('normaliza espaços e corta páginas enormes', () => {
    expect(pageTextForAi('a  \t b\n\n\n\nc')).toBe('a b\n\nc');
    const big = pageTextForAi('x'.repeat(PAGE_TEXT_LIMIT + 10));
    expect(big.length).toBeLessThan(PAGE_TEXT_LIMIT + 50);
    expect(big).toMatch(/cortada/);
  });
});

describe('validação', () => {
  it('comandos da página do painel', () => {
    expect(validAiPageCommand({ type: 'send', text: 'oi' })).toBe(true);
    expect(validAiPageCommand({ type: 'open-link', url: 'javascript:alert(1)' })).toBe(false);
    expect(validAiPageCommand({ type: 'open-link', url: 'https://ok.test' })).toBe(true);
    expect(validAiPageCommand({ type: 'remove-attachment', index: -1 })).toBe(false);
    expect(validAiPageCommand({ type: 'qualquer' })).toBe(false);
  });

  it('comandos da UI: chave, largura e recorte', () => {
    expect(parseCommand({ type: 'ai:set-key', provider: 'anthropic', key: 'sk-ant-abc' })).toEqual({ type: 'ai:set-key', provider: 'anthropic', key: 'sk-ant-abc' });
    expect(parseCommand({ type: 'ai:set-key', provider: 'anthropic', key: null })).not.toBeNull();
    expect(parseCommand({ type: 'ai:set-key', provider: 'outro', key: 'x' })).toBeNull();
    expect(parseCommand({ type: 'ai:set-key', provider: 'openai', key: 'duas partes' })).toBeNull();
    expect(parseCommand({ type: 'ai:width', width: 100 })).toBeNull();
    expect(parseCommand({ type: 'ai:width', width: 500 })).toEqual({ type: 'ai:width', width: 500 });
    expect(parseCommand({ type: 'capture:copy', rect: null })).toEqual({ type: 'capture:copy', rect: null });
    expect(parseCommand({ type: 'capture:save', rect: { x: 1, y: 2, width: 3, height: 4, extra: 1 } }))
      .toEqual({ type: 'capture:save', rect: { x: 1, y: 2, width: 3, height: 4 } });
    expect(parseCommand({ type: 'capture:ai', rect: { x: -1, y: 0, width: 1, height: 1 } })).toBeNull();
    expect(parseCommand({ type: 'capture:mode', mode: 'area' })).toBeNull();
  });
});
