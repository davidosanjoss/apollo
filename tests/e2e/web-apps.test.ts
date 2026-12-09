// Site instalado como aplicativo: janela própria, atalho no menu (pasta temporária), abrir
// pelo atalho com o Apollo aberto ou fechado, link de outro site vira aba, remover.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Apollo, launchSecond, startSite, tempProfile, waitFor, type Cdp, type TestSite } from './harness';

let site: TestSite;
let app: Apollo;
let profile: ReturnType<typeof tempProfile>;
let main: Cdp;
let xdg: string;
let appId = '';

const env = () => ({ APOLLO_TEST_HOOKS: '1', XDG_DATA_HOME: xdg });
/** Janelas de aplicativo abertas: endereço de cada uma. */
const appWindows = () => main.eval<string[]>(`(() => { const w = globalThis.__apolloTest.browser.appWindows; return [...w.open.values()].map((x) => x.webContents.getURL()); })()`);
const mainVisible = () => main.eval<boolean>(`globalThis.__apolloTest.browser.win.isVisible()`);

beforeAll(async () => {
  site = await startSite();
  profile = tempProfile();
  xdg = path.join(profile.dir, 'xdg');
  app = await Apollo.launch(profile.dir, env());
  main = await app.main();
  await app.send({ type: 'tab:navigate', url: `${site.url}/page?title=Caixa+de+entrada+-+Correio` });
  await app.until((s) => app.activeTab(s).title === 'Caixa de entrada - Correio', 'página');
});
afterAll(async () => {
  await app?.quit();
  await site?.close();
  profile?.cleanup();
});

describe('site como aplicativo', () => {
  it('instalar: nome pelo título, atalho no menu e a janela do aplicativo abre', async () => {
    const s0 = await app.state();
    await app.send({ type: 'app:install', tabId: s0.activeTabId! });
    const s = await app.until((x) => x.webApps.length === 1, 'instalado');
    appId = s.webApps[0].id;
    expect(s.webApps[0].name).toBe('Correio');
    const desktop = path.join(xdg, 'applications', `apollo-app-${appId}.desktop`);
    expect(fs.readFileSync(desktop, 'utf8')).toMatch(new RegExp(`^Exec=.* --app=${appId}$`, 'm'));
    await waitFor(async () => (await appWindows())[0]?.startsWith(`${site.url}/page`), 'janela do aplicativo');
    expect(s.tabs.length).toBe(s0.tabs.length); // nenhuma aba nova
  });

  it('chamar o atalho com o Apollo aberto só traz a janela (não abre outra)', async () => {
    await launchSecond(profile.dir, [`--app=${appId}`]);
    await new Promise((r) => setTimeout(r, 800));
    expect(await appWindows()).toHaveLength(1);
  });

  it('link para outro site sai da janela e abre como aba no Apollo', async () => {
    const before = (await app.state()).tabs.length;
    const other = site.url.replace('127.0.0.1', 'localhost');
    await main.eval(`(() => { const w = [...globalThis.__apolloTest.browser.appWindows.open.values()][0];
      w.webContents.executeJavaScript('location.href = ${JSON.stringify(`${other}/page?title=Fora`)}'); return true; })()`);
    await app.until((x) => x.tabs.length === before + 1 && app.activeTab(x).title === 'Fora', 'abriu como aba');
    expect((await appWindows())[0]).toContain('127.0.0.1');
  });

  it('com o Apollo fechado, o atalho abre só o aplicativo (janela do navegador escondida)', async () => {
    await app.quit();
    app = await Apollo.launch(profile.dir, env(), [`--app=${appId}`]);
    main = await app.main();
    await waitFor(async () => (await appWindows()).length === 1, 'aplicativo aberto');
    expect(await mainVisible()).toBe(false);
    // Abrir o Apollo de novo (sem argumentos) mostra a janela do navegador.
    await launchSecond(profile.dir, []);
    await waitFor(() => mainVisible(), 'navegador à mostra');
  });

  it('remover: fecha a janela e apaga o atalho', async () => {
    await app.send({ type: 'app:remove', appId });
    await app.until((x) => x.webApps.length === 0, 'removido');
    await waitFor(async () => (await appWindows()).length === 0, 'janela fechada');
    expect(fs.existsSync(path.join(xdg, 'applications', `apollo-app-${appId}.desktop`))).toBe(false);
  });
});
