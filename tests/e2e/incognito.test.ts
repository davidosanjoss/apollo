// Abas anônimas (Ctrl+Shift+N): no espaço Anônimo, um workspace temporário que só existe
// enquanto houver aba anônima. Sessão só na memória, separada dos workspaces e apagada ao
// fechar a última aba anônima.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { UiState } from '../../src/shared/types';
import { Apollo, startSite, tempProfile, waitFor, type TestSite } from './harness';

let site: TestSite;
let app: Apollo;
let profile: ReturnType<typeof tempProfile>;

beforeAll(async () => {
  site = await startSite();
  profile = tempProfile();
  app = await Apollo.launch(profile.dir, { APOLLO_TEST_HOOKS: '1' });
});
afterAll(async () => {
  await app?.quit();
  await site?.close();
  profile?.cleanup();
});

const incognito = (s: UiState) => s.workspaces.find((w) => w.incognito);
async function go(path: string) {
  await app.send({ type: 'tab:navigate', url: `${site.url}${path}` });
  await app.until((s) => app.activeTab(s).url === `${site.url}${path}` && !app.activeTab(s).loading, path);
}
/** O cookie que o site recebeu ao abrir /cookie na aba ativa. */
async function cookieSeen(): Promise<string> {
  await go('/cookie');
  return site.cookies.get('/cookie') ?? '';
}

describe('abas anônimas', () => {
  let main: string;

  it('Ctrl+Shift+N abre o espaço Anônimo, sem os logins do workspace', async () => {
    await go('/set-cookie?v=normal');
    expect(await cookieSeen()).toContain('login=normal');
    const before = await app.state();
    main = before.activeWorkspaceId;

    // A tecla Ctrl+Shift+N → 'incognito-tab' está nos testes unitários do shortcutFor.
    await (await app.main()).eval(`globalThis.__apolloTest.browser.runShortcut('incognito-tab'); true`);
    const s = await app.until((x) => incognito(x) && x.activeWorkspaceId === incognito(x)!.id, 'espaço Anônimo');
    const anon = incognito(s)!;
    expect(anon.temporary).toBe(true);
    expect(s.tabs).toHaveLength(1);
    expect(s.workspaces.find((w) => w.id === main)!.incognito).toBe(false);
    expect(await app.ui.eval(`document.querySelector('.ws-btn.incognito.active') !== null`)).toBe(true);

    expect(await cookieSeen()).not.toContain('login=normal');
  });

  it('as abas anônimas dividem a sessão; o workspace não vê o login anônimo', async () => {
    await go('/set-cookie?v=anon');
    await app.send({ type: 'incognito:new', url: `${site.url}/cookie` });
    const s = await app.until((x) => x.tabs.length === 2 && app.activeTab(x).url.endsWith('/cookie') && !app.activeTab(x).loading, 'segunda aba anônima');
    expect(s.activeWorkspaceId).toBe(incognito(s)!.id);
    expect(site.cookies.get('/cookie')).toContain('login=anon');

    await app.send({ type: 'workspace:switch', workspaceId: main });
    await app.until((x) => x.activeWorkspaceId === main, 'de volta');
    const seen = await cookieSeen();
    expect(seen).toContain('login=normal');
    expect(seen).not.toContain('login=anon');
  });

  it('"Abrir link em aba anônima" no botão direito abre no espaço Anônimo', async () => {
    await go('/ctx');
    const before = (await app.state()).tabs.length;
    const page = await app.page(`${site.url}/ctx`);
    const m = await app.main();
    await m.eval(`globalThis.__apolloTest.browser.lastPageMenu = null; true`);
    await page.mouseClick('#link', 'right');
    await waitFor(() => m.eval<boolean>(`Boolean(globalThis.__apolloTest.browser.lastPageMenu)`), 'menu de contexto');
    expect(await m.eval<boolean>(`globalThis.__apolloTest.browser.lastPageMenu.run('Abrir link em aba anônima')`)).toBe(true);
    page.close();
    const s = await app.until((x) => x.activeWorkspaceId === incognito(x)?.id && x.tabs.length === 3 && !app.activeTab(x).loading, 'link na aba anônima');
    expect(app.activeTab(s).url).toBe(`${site.url}/page?title=Destino`);
    // O workspace de onde veio o link continua como estava.
    await app.send({ type: 'workspace:switch', workspaceId: main });
    expect((await app.until((x) => x.activeWorkspaceId === main, 'principal')).tabs).toHaveLength(before);
    await app.send({ type: 'workspace:switch', workspaceId: incognito(s)!.id });
    await app.until((x) => x.activeWorkspaceId === incognito(x)?.id, 'anônimo');
  });

  // Fechar a última aba anônima não deixa uma aba nova no lugar nem a sessão viva para a
  // próxima aba anônima.
  it('fechar a última aba anônima apaga o espaço e volta ao workspace', async () => {
    let s = await app.state();
    const anonId = incognito(s)!.id;
    for (const t of s.tabs) await app.send({ type: 'tab:close', tabId: t.id });
    s = await app.until((x) => !x.workspaces.some((w) => w.id === anonId), 'Anônimo apagado');
    expect(s.activeWorkspaceId).toBe(main);
    expect(s.workspaces.some((w) => w.incognito || w.temporary)).toBe(false);

    await app.send({ type: 'incognito:new' });
    s = await app.until((x) => incognito(x) && x.activeWorkspaceId === incognito(x)!.id, 'novo Anônimo');
    expect(incognito(s)!.id).not.toBe(anonId);
    expect(await cookieSeen()).not.toContain('login=anon');
  });

  it('não volta ao reabrir o Apollo', async () => {
    await app.quit();
    app = await Apollo.launch(profile.dir, { APOLLO_TEST_HOOKS: '1' });
    const s = await app.state();
    expect(s.workspaces.some((w) => w.incognito || w.temporary)).toBe(false);
    expect(s.activeWorkspaceId).toBe(main);
  });
});
