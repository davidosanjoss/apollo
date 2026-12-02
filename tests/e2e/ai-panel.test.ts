// Painel de IA (contra provedores falsos) e captura de página.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Apollo, startSite, tempProfile, waitFor, type Cdp, type TestSite } from './harness';
import { aiEnv, startAiServer, type AiServer } from '../fixtures/ai-server';
import { tempDir } from '../helpers';

let site: TestSite;
let ai: AiServer;
let app: Apollo;
let panel: Cdp;
let main: Cdp;
let profile: ReturnType<typeof tempProfile>;
let downloads: ReturnType<typeof tempDir>;

beforeAll(async () => {
  site = await startSite();
  ai = await startAiServer();
  profile = tempProfile();
  downloads = tempDir();
  app = await Apollo.launch(profile.dir, { APOLLO_TEST_HOOKS: '1', APOLLO_TEST_DOWNLOADS_DIR: downloads.dir, ...aiEnv(ai) });
  main = await app.main();
});
afterAll(async () => {
  await app?.quit();
  await ai?.close();
  await site?.close();
  profile?.cleanup();
  downloads?.cleanup();
});

const inPanel = <T>(expr: string) => panel.eval<T>(expr);
const chatRequests = () => ai.requests.filter((r) => r.body);

async function go(p: string, title: string) {
  await app.send({ type: 'tab:navigate', url: `${site.url}${p}` });
  await app.until((s) => app.activeTab(s).title === title && !app.activeTab(s).loading, title);
}

/** Digita e envia pela própria página do painel (Enter na caixa de mensagem). */
async function ask(text: string) {
  await panel.eval(`(() => { const i = document.getElementById('input'); i.value = ${JSON.stringify(text)};
    i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return true; })()`);
}

describe('painel de IA', () => {
  it('abre pelo botão da barra direita e, sem chave, manda configurar', async () => {
    await go('/page?title=Artigo', 'Artigo');
    await app.ui.mouseClick('#ai-btn');
    const open = await app.until((s) => s.ai.open, 'painel aberto');
    // Começa no primeiro assistente (site); a conversa com chave de API é a aba "Chave de API".
    expect(open.ai.assistant).toBe('claude');
    await app.ui.mouseClick('#ai-tabs button[data-assistant="api"]');
    await app.until((s) => s.ai.assistant === 'api', 'aba da chave de API');
    panel = await app.page('apollo://ai/');
    await waitFor(() => inPanel<boolean>(`!document.getElementById('empty-settings').hidden`), 'pedido de chave');
    expect(await app.ui.eval<boolean>(`!document.getElementById('panel-area').hidden`)).toBe(true);

    // O botão leva às Configurações → IA.
    await panel.mouseClick('#empty-settings');
    await waitFor(() => app.ui.eval<boolean>(`!document.querySelector('.settings-section[data-section="ai"]').hidden`), 'seção IA aberta');
    await app.ui.eval(`document.getElementById('settings-close').click(); true`);
  });

  it('chave errada aparece como recusada; a certa lista os modelos', async () => {
    await app.send({ type: 'ai:set-key', provider: 'anthropic', key: 'chave-ruim' });
    let s = await app.until((x) => Boolean(x.settings.ai.providers.find((p) => p.id === 'anthropic')?.error), 'erro da chave');
    expect(s.settings.ai.providers.find((p) => p.id === 'anthropic')?.error).toMatch(/recusada/);

    await app.send({ type: 'ai:set-key', provider: 'anthropic', key: ai.validKey });
    s = await app.until((x) => x.settings.ai.providers.find((p) => p.id === 'anthropic')?.models === 2, 'modelos');
    expect(s.settings.ai.providers.find((p) => p.id === 'anthropic')).toMatchObject({ hasKey: true, error: null });
    // A chave nunca vem para a UI.
    expect(JSON.stringify(s)).not.toContain(ai.validKey);
    await waitFor(() => inPanel<string>(`document.getElementById('model').value`).then((v) => v === 'anthropic:claude-opus-5-5'), 'modelo escolhido');
  });

  it('conversa com a página anexada (texto da aba ativa)', async () => {
    await panel.mouseClick('#attach-page');
    await waitFor(() => inPanel<string>(`document.getElementById('pending').textContent`).then((t) => t.includes('Artigo')), 'página anexada');
    await ask('Resuma a página');
    await waitFor(() => inPanel<string>(`document.querySelector('.msg.assistant .body')?.textContent ?? ''`)
      .then((t) => t === 'Recebi: Resuma a página'), 'resposta');
    const body = JSON.stringify(chatRequests().at(-1)!.body);
    expect(body).toContain('<pagina titulo=\\"Artigo\\"');
    expect(body).toContain('ok'); // texto da página de teste
    expect(await inPanel<string>(`document.querySelector('.msg.user .chip')?.textContent ?? ''`)).toContain('Artigo');
  });

  it('trocar de modelo vale na próxima mensagem', async () => {
    await panel.eval(`(() => { const s = document.getElementById('model'); s.value = 'anthropic:claude-haiku-5-5'; s.dispatchEvent(new Event('change')); return true; })()`);
    await ask('Oi');
    await waitFor(() => chatRequests().at(-1)?.body.model === 'claude-haiku-5-5', 'pedido no Haiku');
    await waitFor(() => inPanel<number>(`document.querySelectorAll('.msg.assistant').length`).then((n) => n === 2), 'segunda resposta');
    // Histórico vai junto.
    expect(chatRequests().at(-1)!.body.messages.map((m: { role: string }) => m.role)).toEqual(['user', 'assistant', 'user']);
  });

  it('botão direito com texto selecionado → "Perguntar à IA sobre o trecho"', async () => {
    const page = await app.page(`${site.url}/page`);
    await page.eval(`(() => { const r = document.createRange(); r.selectNodeContents(document.body); getSelection().removeAllRanges(); getSelection().addRange(r); return true; })()`);
    await main.eval(`globalThis.__apolloTest.browser.lastPageMenu = null; true`);
    await page.mouseClick('body', 'right');
    await waitFor(() => main.eval<boolean>(`Boolean(globalThis.__apolloTest.browser.lastPageMenu)`), 'menu');
    expect(await main.eval<boolean>(`globalThis.__apolloTest.browser.lastPageMenu.run('Perguntar à IA sobre o trecho')`)).toBe(true);
    page.close();
    await waitFor(() => inPanel<string>(`document.getElementById('pending').textContent`).then((t) => t.includes('“ok”')), 'trecho anexado');
  });

  it('nova conversa apaga tudo', async () => {
    await panel.mouseClick('#new-chat');
    await waitFor(() => inPanel<boolean>(`document.querySelectorAll('.msg').length === 0 && document.getElementById('pending').childElementCount === 0`), 'vazio');
  });

  it('abrir um painel lateral comum fecha o de IA (um por vez)', async () => {
    await app.send({ type: 'panel:add', url: `${site.url}/page?title=Painel`, workspaceId: (await app.state()).activeWorkspaceId, mobile: false });
    let s = await app.until((x) => x.activePanelId !== null, 'painel comum');
    expect(s.ai.open).toBe(false);
    await app.send({ type: 'ai:toggle' });
    s = await app.until((x) => x.ai.open, 'IA de novo');
    expect(s.activePanelId).toBeNull();
    await app.send({ type: 'panel:remove', panelId: s.panels[0].id });
  });
});

describe('captura de página', () => {
  it('Capturar → pré-visualização com o tamanho da página', async () => {
    await go('/page?title=Captura', 'Captura');
    await app.send({ type: 'capture:start' });
    const s = await app.until((x) => x.capture && !x.capture.busy && x.capture.width > 0, 'captura pronta');
    expect(s.capture!.mode).toBe('visible');
    await waitFor(() => app.ui.eval<boolean>(`document.getElementById('capture-dialog').open && document.getElementById('capture-img').naturalWidth > 0`), 'imagem na janela');
  });

  it('página inteira', async () => {
    await app.send({ type: 'capture:mode', mode: 'full' });
    const s = await app.until((x) => x.capture?.mode === 'full' && !x.capture.busy && x.capture.width > 0, 'página inteira');
    expect(s.capture!.notice).toBeNull();
  });

  it('salvar (só o recorte) grava um PNG na pasta de downloads', async () => {
    await app.send({ type: 'capture:save', rect: { x: 0, y: 0, width: 40, height: 30 } });
    const s = await app.until((x) => Boolean(x.capture?.savedPath), 'salva');
    const file = s.capture!.savedPath!;
    expect(path.dirname(file)).toBe(downloads.dir);
    expect(path.basename(file)).toMatch(/^Captura \d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d\.png$/);
    const png = fs.readFileSync(file);
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([40, 30]); // largura e altura do recorte
  });

  it('"Perguntar à IA" anexa a imagem no painel e ela vai no pedido', async () => {
    await app.send({ type: 'capture:ai', rect: null });
    const s = await app.until((x) => !x.capture && x.ai.open, 'captura no painel');
    expect(s.capture).toBeNull();
    await waitFor(() => inPanel<boolean>(`Boolean(document.querySelector('#pending .chip img'))`), 'miniatura anexada');
    await ask('O que tem na imagem?');
    await waitFor(() => chatRequests().at(-1)?.body.messages.at(-1).content.some((c: { type: string }) => c.type === 'image'), 'imagem enviada');
    const img = chatRequests().at(-1)!.body.messages.at(-1).content.find((c: { type: string }) => c.type === 'image');
    expect(img.source.media_type).toBe('image/png');
    expect(img.source.data.length).toBeGreaterThan(100);
  });

  it('fechar a janela da captura limpa o estado', async () => {
    await app.send({ type: 'capture:start' });
    await app.until((x) => x.capture && !x.capture.busy, 'captura');
    await app.ui.eval(`document.getElementById('capture-close').click(); true`);
    await app.until((x) => x.capture === null, 'fechada');
  });
});
