// Mini janela: a página da aba vai para uma janelinha sempre por cima, sem recarregar, e volta.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Apollo, startSite, tempProfile, waitFor, type Cdp, type TestSite } from './harness';

let site: TestSite;
let app: Apollo;
let profile: ReturnType<typeof tempProfile>;
let main: Cdp;
let page: Cdp;
let tabId = '';

const B = 'globalThis.__apolloTest.browser';
const mini = () => main.eval<{ onTop: boolean; title: string; hasPage: boolean } | null>(`(() => { const w = ${B}.minis.windowOf(${JSON.stringify(tabId)});
  if (!w) return null; return { onTop: w.isAlwaysOnTop(), title: w.getTitle(), hasPage: w.contentView.children.length === 1 }; })()`);

beforeAll(async () => {
  site = await startSite();
  profile = tempProfile();
  app = await Apollo.launch(profile.dir, { APOLLO_TEST_HOOKS: '1' });
  main = await app.main();
  await app.send({ type: 'tab:navigate', url: `${site.url}/page?title=Placar` });
  const s = await app.until((x) => app.activeTab(x).title === 'Placar' && !app.activeTab(x).loading, 'página');
  tabId = s.activeTabId!;
  page = await app.page(`${site.url}/page?title=Placar`);
  await page.eval('window.__estado = 42; true'); // some se a página recarregar
});
afterAll(async () => {
  page?.close();
  await app?.quit();
  await site?.close();
  profile?.cleanup();
});

describe('mini janela', () => {
  it('leva a página (sem recarregar) para uma janela sempre por cima; a janela principal fica com outra aba', async () => {
    await app.send({ type: 'tab:mini', tabId });
    const s = await app.until((x) => x.tabs.find((t) => t.id === tabId)?.mini === true, 'na mini janela');
    expect(s.activeTabId).not.toBe(tabId);
    const m = await waitFor(() => mini(), 'janela');
    // Sem tela (--ozone-platform=headless) o Chromium não guarda o "sempre por cima"; no KDE
    // quem mantém por cima é o script do KWin, pelo título (tests/unit/kde-pip.test.ts).
    if (process.env.APOLLO_E2E_SHOW) expect(m.onTop).toBe(true);
    expect(m.title).toBe('Placar — mini janela');
    expect(m.hasPage).toBe(true);
    expect(await page.eval<number>('window.__estado')).toBe(42);
    expect(await main.eval<boolean>(`${B}.win.contentView.children.some((v) => v === ${B}.views.get(${JSON.stringify(tabId)}))`)).toBe(false);
  });

  it('clicar na aba traz a página de volta (e fecha a mini janela)', async () => {
    await app.send({ type: 'tab:activate', tabId });
    await app.until((x) => x.activeTabId === tabId && !x.tabs.find((t) => t.id === tabId)!.mini, 'de volta');
    await waitFor(async () => (await mini()) === null, 'mini janela fechada');
    expect(await main.eval<boolean>(`${B}.attachedTabId === ${JSON.stringify(tabId)}`)).toBe(true);
    expect(await page.eval<number>('window.__estado')).toBe(42);
  });

  it('fechar a mini janela pelo X também devolve a página para a aba', async () => {
    await app.send({ type: 'tab:mini', tabId });
    await waitFor(() => mini(), 'janela');
    await main.eval(`${B}.minis.windowOf(${JSON.stringify(tabId)}).close(); true`);
    await app.until((x) => x.activeTabId === tabId && !x.tabs.find((t) => t.id === tabId)!.mini, 'de volta');
    expect(await page.eval<number>('window.__estado')).toBe(42);
  });

  it('fechar a aba fecha a mini janela', async () => {
    await app.send({ type: 'tab:mini', tabId });
    await waitFor(() => mini(), 'janela');
    await app.send({ type: 'tab:close', tabId });
    await waitFor(async () => (await mini()) === null, 'mini janela fechada');
  });
});

describe('mini janela ao sair', () => {
  // Encerrar com a página fora da janela principal não pode travar (o harness mataria o processo).
  it('com uma mini janela aberta, o Apollo encerra sozinho', async () => {
    await app.send({ type: 'tab:navigate', url: `${site.url}/page?title=Outra` });
    const s = await app.until((x) => app.activeTab(x).title === 'Outra', 'página');
    tabId = s.activeTabId!;
    await app.send({ type: 'tab:mini', tabId });
    await waitFor(() => mini(), 'janela');
    page?.close();
    page = undefined as unknown as Cdp;
    await app.quit();
    const proc = (app as unknown as { proc: { exitCode: number | null; signalCode: string | null } }).proc;
    expect(proc.signalCode).toBeNull(); // não precisou de SIGKILL
  });
});
