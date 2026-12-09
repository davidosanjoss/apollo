// Silenciar aba (alto-falante na aba, Ctrl+M, menu e paleta) e fechar abas duplicadas.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Apollo, startSite, tempProfile, waitFor, type Cdp, type TestSite } from './harness';

let site: TestSite;
let app: Apollo;
let profile: ReturnType<typeof tempProfile>;
let main: Cdp;

beforeAll(async () => {
  site = await startSite();
  profile = tempProfile();
  app = await Apollo.launch(profile.dir, { APOLLO_TEST_HOOKS: '1' });
  main = await app.main();
});
afterAll(async () => {
  await app?.quit();
  await site?.close();
  profile?.cleanup();
});

/** O som da aba está desligado na página de verdade (webContents). */
const pageMuted = (tabId: string) => main.eval<boolean>(`(() => { const b = globalThis.__apolloTest.browser;
  return b.views.get(${JSON.stringify(tabId)}).webContents.isAudioMuted(); })()`);

describe('som da aba', () => {
  it('aba tocando som mostra o alto-falante; clicar silencia, e Ctrl+M devolve o som', async () => {
    await app.send({ type: 'tab:navigate', url: `${site.url}/beep?title=Som` });
    let s = await app.until((x) => app.activeTab(x).title === 'Som' && app.activeTab(x).audible, 'aba tocando som', 15_000);
    const id = s.activeTabId!;
    const button = `document.querySelector('.tab[data-tab-id="${id}"] .audio')`;
    await waitFor(() => app.ui.eval<boolean>(`!${button}.hidden`), 'alto-falante na aba');

    await app.ui.eval(`${button}.click(); true`);
    s = await app.until((x) => app.activeTab(x).muted, 'aba silenciada');
    expect(await pageMuted(id)).toBe(true);
    expect(await app.ui.eval<boolean>(`document.querySelector('.tab[data-tab-id="${id}"]').classList.contains('muted')`)).toBe(true);

    await main.eval(`globalThis.__apolloTest.browser.runShortcut('mute-tab'); true`);
    await app.until((x) => !app.activeTab(x).muted, 'som de volta');
    expect(await pageMuted(id)).toBe(false);
  });

  it('o silêncio continua depois de hibernar e acordar a aba', async () => {
    const id = (await app.state()).activeTabId!;
    await app.send({ type: 'tab:mute', tabId: id, muted: true });
    await app.send({ type: 'tab:new' });
    await app.send({ type: 'tab:hibernate', tabId: id });
    await app.until((x) => x.tabs.find((t) => t.id === id)!.dormant, 'hibernou');
    await app.send({ type: 'tab:activate', tabId: id });
    await app.until((x) => !x.tabs.find((t) => t.id === id)!.dormant, 'acordou');
    expect(await pageMuted(id)).toBe(true);
    expect((await app.state()).tabs.find((t) => t.id === id)!.muted).toBe(true);
  });

  it('"silenciar todas" e "reativar todas"', async () => {
    await app.send({ type: 'tabs:mute-all', muted: false });
    await app.until((x) => x.tabs.every((t) => !t.muted), 'nenhuma silenciada');
    await app.send({ type: 'tab:new', url: `${site.url}/beep?title=Som2` });
    await app.until((x) => x.tabs.filter((t) => t.audible).length === 2, 'duas tocando', 15_000);
    await app.send({ type: 'tabs:mute-all', muted: true });
    await app.until((x) => x.tabs.filter((t) => t.audible).every((t) => t.muted), 'todas silenciadas');
  });
});

describe('abas duplicadas', () => {
  it('fecha as cópias da mesma página e mantém a ativa', async () => {
    for (const t of (await app.state()).tabs) await app.send({ type: 'tab:close', tabId: t.id });
    const a = `${site.url}/page?title=A`;
    await app.send({ type: 'tab:navigate', url: a });
    await app.send({ type: 'tab:new', url: `${site.url}/page?title=B` });
    await app.send({ type: 'tab:new', url: `${a}#fim` });
    const s = await app.until((x) => x.tabs.length === 3 && x.tabs.every((t) => !t.loading && t.title), 'três abas');
    const active = s.activeTabId;
    await app.send({ type: 'tabs:close-duplicates' });
    const after = await app.until((x) => x.tabs.length === 2, 'fechou a cópia');
    expect(after.activeTabId).toBe(active);
    expect(after.tabs.map((t) => t.title).sort()).toEqual(['A', 'B']);
  });
});
