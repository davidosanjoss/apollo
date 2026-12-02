// Painel de IA com os sites dos assistentes (assinatura): a barra troca entre eles sem perder a
// conversa, e "Página", "Trecho", "Captura" e "Levar para…" põem o conteúdo no campo de mensagem
// do site, sem nunca enviar. Aqui com sites falsos no servidor local (os de verdade exigem login).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Apollo, startSite, tempProfile, waitFor, type Cdp, type TestSite } from './harness';

let site: TestSite;
let app: Apollo;
let main: Cdp;
let profile: ReturnType<typeof tempProfile>;
const fake = (kind: string, name: string) => `${site.url}/fake-ai?kind=${kind}&name=${name}`;

beforeAll(async () => {
  site = await startSite();
  profile = tempProfile();
  app = await Apollo.launch(profile.dir, {
    APOLLO_TEST_HOOKS: '1',
    APOLLO_TEST_AI_SITES: JSON.stringify({ claude: fake('pm', 'Claude'), chatgpt: fake('late', 'ChatGPT'), gemini: fake('ta', 'Gemini') }),
  });
  main = await app.main();
});
afterAll(async () => {
  await app?.quit();
  await site?.close();
  profile?.cleanup();
});

const ui = <T>(expr: string) => app.ui.eval<T>(expr);
/** Página do site falso de um assistente (a vista do painel). */
const assistant = (kind: string) => app.page(`${site.url}/fake-ai?kind=${kind}`);
const composer = async (kind: string) => { const p = await assistant(kind); try { return await p.eval<string | null>('window.composer()'); } finally { p.close(); } };
const inSite = async <T>(kind: string, expr: string) => { const p = await assistant(kind); try { return await p.eval<T>(expr); } finally { p.close(); } };
const clipboard = () => main.eval<string>(`globalThis.__apolloTest.clipboard()`);
const setClipboard = (t: string) => main.eval(`Promise.resolve(globalThis.__apolloTest.setClipboard(${JSON.stringify(t)})).then(() => true)`);

async function open(path: string) {
  await app.send({ type: 'tab:navigate', url: `${site.url}${path}` });
  await app.until((x) => app.activeTab(x).url === `${site.url}${path}` && !app.activeTab(x).loading, path);
}

describe('painel de IA: assistentes por assinatura', () => {
  it('abre no primeiro assistente (Claude, site oficial) com a barra de assistentes', async () => {
    await open('/article');
    await app.ui.mouseClick('#ai-btn');
    const s = await app.until((x) => x.ai.open, 'aberto');
    expect(s.ai.assistant).toBe('claude');
    expect(s.ai.assistants.map((a) => a.name)).toEqual(['Claude', 'ChatGPT', 'Gemini', 'Chave de API']);
    expect(await ui<string[]>(`[...document.querySelectorAll('#ai-tabs button')].map((b) => b.textContent)`)).toEqual(['Claude', 'ChatGPT', 'Gemini', 'Chave de API']);
    expect(await ui<boolean>(`!document.getElementById('ai-actions').hidden && !document.getElementById('ai-bar').classList.contains('api')`)).toBe(true);
    await waitFor(async () => (await app.targets()).some((t) => t.url.includes('kind=pm')), 'site do Claude carregado');
  });

  it('"Página" põe título, endereço e texto da aba no campo, sem enviar; a área de transferência volta', async () => {
    await setClipboard('o que eu tinha copiado');
    await app.ui.mouseClick('#ai-page');
    await waitFor(async () => (await composer('pm'))?.includes('Sobre esta página: Notícia'), 'colado no Claude');
    const text = (await composer('pm'))!;
    expect(text).toContain(`${site.url}/article`);
    expect(text).toContain('Parágrafo 3. O cálculo diferencial');
    expect(await inSite<number>('pm', 'window.sent')).toBe(0);
    await waitFor(async () => (await clipboard()) === 'o que eu tinha copiado', 'área de transferência restaurada');
  });

  it('"Trecho" sem seleção avisa; com seleção, põe o trecho', async () => {
    await app.ui.mouseClick('#ai-selection');
    let s = await app.until((x) => x.ai.notice !== null, 'aviso');
    expect(s.ai.notice).toMatch(/Selecione um trecho/);
    expect(await ui<boolean>(`!document.getElementById('ai-notice').hidden`)).toBe(true);
    await app.ui.mouseClick('#ai-notice-close');
    await app.until((x) => x.ai.notice === null, 'aviso fechado');

    const page = await app.page(`${site.url}/article`);
    await page.eval(`(() => { const r = document.createRange(); r.selectNodeContents(document.querySelector('h1')); getSelection().removeAllRanges(); getSelection().addRange(r); return true; })()`);
    page.close();
    await app.ui.mouseClick('#ai-selection');
    await waitFor(async () => (await composer('pm'))?.includes('Limites e derivadas'), 'trecho no Claude');
    expect(await composer('pm')).toMatch(/Trecho de http/);
    s = await app.state();
    expect(s.ai.notice).toBeNull();
  });

  it('trocar de assistente mantém cada site aberto (a conversa não se perde)', async () => {
    const boot = await inSite<number>('pm', 'window.boot');
    await app.ui.mouseClick('#ai-tabs button[data-assistant="chatgpt"]');
    let s = await app.until((x) => x.ai.assistant === 'chatgpt', 'ChatGPT');
    await waitFor(async () => (await app.targets()).some((t) => t.url.includes('kind=late')), 'site do ChatGPT carregado');
    expect(s.ai.assistants.find((a) => a.id === 'claude')!.loaded).toBe(true);
    // Campo que só aparece depois de carregar: o Apollo espera por ele.
    await app.ui.mouseClick('#ai-page');
    await waitFor(async () => (await composer('late'))?.includes('Sobre esta página'), 'colado no ChatGPT');
    await app.ui.mouseClick('#ai-tabs button[data-assistant="claude"]');
    s = await app.until((x) => x.ai.assistant === 'claude', 'Claude de novo');
    expect(await inSite<number>('pm', 'window.boot')).toBe(boot); // mesma página, não recarregou
  });

  it('"Levar para…": o que está escrito vai para outro assistente (para comparar respostas)', async () => {
    await main.eval(`globalThis.__apolloTest.browser.lastMenu = null; true`);
    await app.ui.mouseClick('#ai-send-to');
    await waitFor(() => main.eval<boolean>(`Boolean(globalThis.__apolloTest.browser.lastMenu)`), 'menu');
    expect(await main.eval<string[]>(`globalThis.__apolloTest.browser.lastMenu.map((i) => i.label)`))
      .toEqual(['Levar o que está escrito no Claude para…', 'ChatGPT', 'Gemini']);
    await main.eval(`globalThis.__apolloTest.browser.lastMenu.find((i) => i.label === 'Gemini').click(); true`);
    await app.until((x) => x.ai.assistant === 'gemini', 'foi para o Gemini');
    await waitFor(async () => (await composer('ta'))?.includes('Limites e derivadas'), 'texto no Gemini (textarea)');
    expect(await inSite<number>('ta', 'window.sent')).toBe(0);
  });

  it('captura → "Perguntar à IA" cola a imagem no assistente', async () => {
    await app.ui.mouseClick('#ai-capture');
    await app.until((x) => x.capture !== null && !x.capture.busy, 'capturada');
    await app.send({ type: 'capture:ai', rect: { x: 0, y: 0, width: 200, height: 100 } });
    await app.until((x) => x.capture === null, 'diálogo fechado');
    await waitFor(async () => (await inSite<string[][]>('ta', 'window.pastes')).some((p) => p.includes('image/png')), 'imagem colada');
  });

  it('"Nova conversa" volta ao começo do site', async () => {
    const boot = await inSite<number>('ta', 'window.boot');
    await app.ui.mouseClick('#ai-new');
    await waitFor(async () => (await inSite<number>('ta', 'window.boot')) !== boot, 'recarregou');
    expect(await composer('ta')).toBe('');
  });

  it('site sem campo de mensagem (sem login): conteúdo fica na área de transferência, com aviso', async () => {
    await main.eval(`(() => { const ai = globalThis.__apolloTest.browser.ai; const v = [...ai.sites.entries()].find(([k]) => k.endsWith('|gemini'))[1];
      v.webContents.loadURL(${JSON.stringify(`${site.url}/fake-ai?kind=none&name=Login`)}); return true; })()`);
    await waitFor(async () => (await app.targets()).some((t) => t.url.includes('kind=none')), 'página de login');
    await app.ui.mouseClick('#ai-page');
    const s = await app.until((x) => x.ai.notice !== null, 'aviso', 15_000);
    expect(s.ai.notice).toMatch(/Não achei o campo de mensagem do Gemini.*Ctrl\+V/);
    expect(await clipboard()).toContain('Sobre esta página: Notícia');
  });

  it('"Chave de API" mostra a conversa do Apollo (só a linha dos assistentes)', async () => {
    await app.ui.mouseClick('#ai-tabs button[data-assistant="api"]');
    await app.until((x) => x.ai.assistant === 'api' && x.ai.notice === null, 'API');
    await waitFor(async () => (await app.targets()).some((t) => t.url.startsWith('apollo://ai')), 'página da IA');
    expect(await ui<boolean>(`document.getElementById('ai-bar').classList.contains('api')`)).toBe(true);
  });

  it('configurações: escolher quais assistentes aparecem e a ordem', async () => {
    await app.send({ type: 'settings:ai-assistants', assistants: ['gemini', 'claude', 'api'] });
    const s = await app.until((x) => x.ai.assistants.length === 3, 'sem o ChatGPT');
    expect(s.ai.assistants.map((a) => a.id)).toEqual(['gemini', 'claude', 'api']);
    // O site do ChatGPT (aberto antes) foi fechado.
    await waitFor(async () => !(await app.targets()).some((t) => t.url.includes('kind=late')), 'ChatGPT fechado');
    await app.ui.mouseClick('#settings-btn');
    await waitFor(() => ui<boolean>(`!document.getElementById('settings-page').hidden`), 'configurações');
    await app.ui.mouseClick('#settings-nav button[data-section="ai"]');
    expect(await ui<string[]>(`[...document.querySelectorAll('#ai-assistants .ai-assistant')].map((r) => r.dataset.assistant + ':' + r.querySelector('input').checked)`))
      .toEqual(['gemini:true', 'claude:true', 'api:true', 'chatgpt:false']);
    // Subir o Claude pela tela.
    await app.ui.mouseClick('#ai-assistants .ai-assistant[data-assistant="claude"] button[title="Subir"]');
    await app.until((x) => x.ai.assistants[0]?.id === 'claude', 'Claude primeiro');
    await ui(`document.getElementById('settings-close').click(); true`);
  });

  it('cada workspace tem os seus logins: o site do assistente é outro em outro workspace', async () => {
    await app.send({ type: 'ai:assistant', assistant: 'claude' });
    const boot = await waitFor(() => inSite<number>('pm', 'window.boot'), 'Claude');
    await app.send({ type: 'workspace:create', name: 'Trabalho', color: '#7c5cff', home: 'apollo://home' });
    const s = await app.until((x) => x.workspaces.find((w) => w.id === x.activeWorkspaceId)?.name === 'Trabalho', 'workspace novo');
    await waitFor(async () => (await app.targets()).filter((t) => t.url.includes('kind=pm')).length === 2, 'outro site do Claude');
    await app.send({ type: 'workspace:delete', workspaceId: s.activeWorkspaceId });
    await waitFor(async () => (await app.targets()).filter((t) => t.url.includes('kind=pm')).length === 1, 'o do workspace excluído fechou');
    expect(await inSite<number>('pm', 'window.boot')).toBe(boot);
  });
});
