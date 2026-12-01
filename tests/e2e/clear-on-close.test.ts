// Apagar dados do site ao fechar: quando a última aba do site marcado fecha (e ao fechar o
// Apollo), cookies e armazenamento dele somem; os outros sites ficam como estão.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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

async function go(url: string, title: string) {
  await app.send({ type: 'tab:navigate', url });
  return app.until((s) => app.activeTab(s).title === title && !app.activeTab(s).loading, title);
}
/** Cookies do workspace ativo (pelo processo principal), como "host=nome". */
async function cookies(): Promise<string[]> {
  const main = await app.main();
  return main.eval<string[]>(`(async () => { const b = globalThis.__apolloTest.browser;
    const list = await b.sessionFor(b.activeWorkspaceId).cookies.get({});
    return list.map((c) => c.domain.replace(/^\\./, '') + '=' + c.name).sort(); })()`);
}

describe('apagar dados do site ao fechar', () => {
  it('última aba do site marcado fecha: cookies e localStorage dele somem; os outros ficam', async () => {
    await go(`${site.thirdParty}/set-cookie?v=fica`, 'cookie'); // localhost: não marcado
    await app.send({ type: 'tab:create' });
    await go(`${site.url}/set-cookie?v=some`, 'cookie'); // 127.0.0.1: será marcado
    await go(`${site.url}/page?title=Marcado`, 'Marcado');
    const page = await app.page(`${site.url}/page?title=Marcado`);
    await page.eval(`localStorage.setItem('x', '1'); true`);
    page.close();
    expect(await cookies()).toEqual(['127.0.0.1=login', 'localhost=login']);

    await app.send({ type: 'privacy:set', scope: 'site', feature: 'clearOnClose', enabled: true });
    const s = await app.until((x) => x.sitePrivacy?.toggles.clearOnClose === true, 'regra do site');
    await app.send({ type: 'tab:close', tabId: s.activeTabId! });
    await waitFor(async () => (await cookies()).join() === 'localhost=login', 'cookie do site marcado apagado', 10_000);

    // O localStorage também: a página nova do site começa vazia.
    await app.send({ type: 'tab:create' });
    await go(`${site.url}/page?title=Depois`, 'Depois');
    const again = await app.page(`${site.url}/page?title=Depois`);
    expect(await again.eval<string | null>(`localStorage.getItem('x')`)).toBeNull();
    again.close();
  });

  it('enquanto há aba do site aberta, nada é apagado', async () => {
    await go(`${site.url}/set-cookie?v=aberta`, 'cookie');
    await go(`${site.url}/page?title=Aberta`, 'Aberta');
    await new Promise((r) => setTimeout(r, 4000)); // passou do tempo de espera
    expect(await cookies()).toContain('127.0.0.1=login');
  });

  it('ao fechar o Apollo, o site marcado é apagado mesmo com aba aberta', async () => {
    await app.quit();
    app = await Apollo.launch(profile.dir, { APOLLO_TEST_HOOKS: '1' });
    expect(await cookies()).toEqual(['localhost=login']);
  });
});
