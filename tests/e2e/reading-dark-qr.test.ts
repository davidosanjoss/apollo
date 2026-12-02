// Ler depois (lista separada dos favoritos), modo escuro forçado por site e QR code do endereço.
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

const ui = <T>(expr: string) => app.ui.eval<T>(expr);
async function go(path: string, title: string) {
  await app.send({ type: 'tab:navigate', url: `${site.url}${path}` });
  await app.until((s) => app.activeTab(s).title === title && !app.activeTab(s).loading, title);
}
async function rightClick(page: Cdp, selector: string): Promise<string[]> {
  await main.eval(`globalThis.__apolloTest.browser.lastPageMenu = null; true`);
  await page.mouseClick(selector, 'right');
  return waitFor(() => main.eval<string[] | null>(`(() => { const m = globalThis.__apolloTest.browser.lastPageMenu;
    return m && m.items.map((i) => i.type === 'separator' ? '—' : i.label); })()`), 'menu de contexto');
}
const choose = (label: string) => main.eval<boolean>(`globalThis.__apolloTest.browser.lastPageMenu.run(${JSON.stringify(label)})`);

describe('ler depois', () => {
  it('botão na barra de endereço guarda a página; de novo, tira', async () => {
    await go('/page?title=Artigo', 'Artigo');
    expect(await ui<boolean>(`document.getElementById('reading-btn').hidden`)).toBe(false);
    await app.ui.mouseClick('#reading-btn');
    const s = await app.until((x) => x.readingSaved, 'na lista');
    expect(s.readingList.map((i) => i.title)).toEqual(['Artigo']);
    expect(s.bookmarks).toHaveLength(0); // separado dos favoritos
    expect(await ui<string>(`document.getElementById('reading-unread').textContent`)).toBe('1');
    await app.ui.mouseClick('#reading-btn');
    await app.until((x) => !x.readingSaved && x.readingList.length === 0, 'fora da lista');
  });

  it('botão direito num link → "Ler depois"; abrir pela lista abre a página e marca como lida', async () => {
    await go('/ctx', 'Contexto');
    const page = await app.page(`${site.url}/ctx`);
    expect(await rightClick(page, '#link')).toContain('Ler depois');
    await choose('Ler depois');
    page.close();
    const s = await app.until((x) => x.readingList.length === 1, 'link na lista');
    expect(s.readingList[0]).toMatchObject({ title: 'Ir ao destino', url: `${site.url}/page?title=Destino`, readAt: null });

    await app.ui.mouseClick('#reading-list-btn');
    await waitFor(() => ui<boolean>(`document.getElementById('reading-dialog').open`), 'lista aberta');
    await waitFor(() => ui<number>(`document.querySelectorAll('#reading-list li.item').length`).then((n) => n === 1), 'item na lista');
    const tabs = (await app.state()).tabs.length;
    await app.ui.mouseClick('#reading-list li.item .open');
    const after = await app.until((x) => app.activeTab(x).title === 'Destino' && !app.activeTab(x).loading, 'página aberta');
    expect(after.tabs.length).toBe(tabs + 1); // a aba atual não era a página inicial: abre numa nova
    expect(after.readingList[0].readAt).not.toBeNull();
    expect(await ui<boolean>(`document.getElementById('reading-unread').hidden`)).toBe(true);
  });
});

describe('modo escuro forçado', () => {
  const filter = (p: Cdp) => p.eval<string>(`getComputedStyle(document.documentElement).filter`);

  it('liga pelo botão direito, vale na hora e ao reabrir o site; desliga do mesmo jeito', async () => {
    await go('/page?title=Claro', 'Claro');
    let page = await app.page(`${site.url}/page?title=Claro`);
    expect(await filter(page)).toBe('none');
    expect(await rightClick(page, 'body')).toContain('Modo escuro neste site');
    await choose('Modo escuro neste site');
    await waitFor(async () => (await filter(page)).includes('invert(1)'), 'página invertida');
    expect((await app.state()).darkSite).toMatchObject({ on: true });
    page.close();
    await go('/page?title=Outra', 'Outra'); // mesma página do site: já nasce escura
    page = await app.page(`${site.url}/page?title=Outra`);
    expect(await filter(page)).toContain('invert(1)');
    // Regressão: CSS inserido com origem "user" não saía (removeInsertedCSS não fazia nada).
    await app.send({ type: 'dark:toggle' });
    await waitFor(async () => (await filter(page)) === 'none', 'volta ao normal');
    page.close();
  });
});

describe('QR code', () => {
  it('mostra o QR do endereço da aba; fechar some', async () => {
    await go('/page?title=Celular', 'Celular');
    await app.send({ type: 'qr:show' });
    const s = await app.until((x) => x.qr !== null, 'qr');
    expect(s.qr!.url).toBe(`${site.url}/page?title=Celular`);
    expect(s.qr!.svg).toMatch(/^<svg[\s\S]*<\/svg>\s*$/);
    await waitFor(() => ui<boolean>(`document.getElementById('qr-dialog').open
      && document.getElementById('qr-img').naturalWidth > 0`), 'diálogo com a imagem');
    await ui(`(document.getElementById('qr-dialog').close(), true)`);
    await app.until((x) => x.qr === null, 'fechou');
  });
});
