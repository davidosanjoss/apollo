// Fase 2d: monitor de memória.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Apollo, sleep, startSite, tempProfile, waitFor, type TestSite } from './harness';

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

/** O monitor é uma folha por cima da página (canto inferior direito), com a própria página. */
const sheet = () => app.page('apollo://sheet/index.html?memory');
const sheetBounds = () => app.main().then((m) => m.eval<{ x: number; y: number; width: number; height: number } | null>(
  'globalThis.__apolloTest.browser.memorySheet.bounds'));

async function open(path: string, title: string, newTab = true) {
  if (newTab) await app.send({ type: 'tab:new' });
  await app.send({ type: 'tab:navigate', url: `${site.url}${path}` });
  return app.until((s) => app.activeTab(s).title === title && !app.activeTab(s).loading, `abrir ${title}`);
}

describe('monitor de memória', () => {
  it('fechado: nada é medido', async () => {
    await open('/page?title=Um', 'Um', false);
    await open('/page?title=Dois', 'Dois');
    expect((await app.state()).memory).toBeNull();
  });

  it('abrir mostra o total e cada aba, flutuando no canto inferior direito (a página não encolhe)', async () => {
    const page = await app.page(`${site.url}/page?title=Dois`);
    const before = await page.eval<number>('innerWidth');

    await app.send({ type: 'memory:toggle', open: true });
    const s = await app.until((x) => x.memory !== null && x.memory.tabs.length === 2, 'relatório');
    const m = s.memory!;
    expect(m.totalMb).toBeGreaterThan(50);
    expect(m.otherMb).toBeGreaterThan(0);
    expect(m.tabs.every((t) => t.mb !== null && t.mb > 0)).toBe(true);
    expect(m.tabs.find((t) => t.visible)!.title).toBe('Dois');
    const sh = await sheet();
    await waitFor(async () => (await sh.eval<number>('document.querySelectorAll(".row").length')) === 2, 'linhas na folha');
    const b = await waitFor(sheetBounds, 'folha visível');
    const views = await app.ui.eval<{ right: number; bottom: number }>(`(() => { const r = document.getElementById('views').getBoundingClientRect(); return { right: r.right, bottom: r.bottom }; })()`);
    expect(b.x + b.width).toBe(Math.round(views.right) - 12);
    expect(b.y + b.height).toBe(Math.round(views.bottom) - 12);
    await sleep(300);
    expect(await page.eval<number>('innerWidth')).toBe(before);
    page.close();
  });

  // Regressão: a primeira medida saía antes de a fonte carregar e, sem mudança no modelo, ninguém
  // media de novo: a folha ficava mais alta que o conteúdo (deslocada para cima) até reabrir.
  it('mede de novo quando a fonte termina de carregar', async () => {
    const sh = await sheet();
    const before = (await sheetBounds())!;
    await sh.eval(`document.body.style.fontSize = '18px'; document.fonts.dispatchEvent(new Event('loadingdone')); 1`);
    const box = await sh.eval<number>('Math.ceil(document.getElementById("box").getBoundingClientRect().height)');
    await waitFor(async () => (await sheetBounds())?.height === box, 'altura nova');
    const after = (await sheetBounds())!;
    expect(after.height).toBeGreaterThan(before.height);
    expect(after.y + after.height).toBe(before.y + before.height); // continua presa no canto de baixo
    await sh.eval(`document.body.style.fontSize = ''; document.fonts.dispatchEvent(new Event('loadingdone')); 1`);
    await waitFor(async () => (await sheetBounds())?.height === before.height, 'altura de volta');
  });

  it('acompanha a área da página quando a janela muda de tamanho', async () => {
    const m = await app.main();
    const [w, h] = await m.eval<[number, number]>('globalThis.__apolloTest.browser.win.getContentSize()');
    const views = () => app.ui.eval<{ right: number; bottom: number }>(`(() => { const r = document.getElementById('views').getBoundingClientRect(); return { right: Math.round(r.right), bottom: Math.round(r.bottom) }; })()`);
    try {
      await m.eval(`globalThis.__apolloTest.browser.win.setContentSize(${w - 160}, ${h - 120})`);
      await waitFor(async () => {
        const [b, v] = [await sheetBounds(), await views()];
        return b !== null && v.bottom < h - 60 && b.x + b.width === v.right - 12 && b.y + b.height === v.bottom - 12;
      }, 'folha no canto novo');
    } finally {
      await m.eval(`globalThis.__apolloTest.browser.win.setContentSize(${w}, ${h})`);
    }
  });

  it('botão "Hibernar" no painel libera a aba (clique real)', async () => {
    let s = await app.state();
    const um = s.memory!.tabs.find((t) => t.title === 'Um')!;
    const sh = await sheet();
    await sh.mouseClick(`.row[data-key="${um.id}"] .act`);
    s = await app.until((x) => x.memory!.tabs.find((t) => t.id === um.id)!.mb === null, 'Um hibernada no relatório');
    expect(s.tabs.find((t) => t.id === um.id)!.dormant).toBe(true);
    await waitFor(async () => (await sh.eval<string>(`document.querySelector('.row[data-key="${um.id}"] .val').textContent`)) === 'hibernada', 'hibernada na folha');
  });

  it('lista abas de todos os workspaces; clicar leva até a aba', async () => {
    await app.send({ type: 'workspace:create', name: 'Trabalho', color: '#123456', home: '' });
    let s = await app.until((x) => x.workspaces.length === 2, 'workspace');
    await open('/page?title=Relatorio', 'Relatorio', false);
    s = await app.until((x) => x.memory!.tabs.some((t) => t.title === 'Relatorio'), 'aba do Trabalho no relatório');
    const principal = s.workspaces.find((w) => w.name === 'Principal')!.id;
    const dois = s.memory!.tabs.find((t) => t.title === 'Dois')!;
    expect(dois.workspaceId).toBe(principal);

    await (await sheet()).mouseClick(`.row[data-key="${dois.id}"] .n`);
    s = await app.until((x) => x.activeWorkspaceId === principal && x.activeTabId === dois.id, 'foi para a aba');
  });

  it('limite de memória é salvo', async () => {
    await (await sheet()).eval(`(() => { const s = document.querySelector('select'); s.value = '4096'; s.dispatchEvent(new Event('change')); return true; })()`);
    await app.until((x) => x.memory!.limitMb === 4096, 'limite salvo');
  });

  it('fechar para de medir e some a folha', async () => {
    await app.send({ type: 'memory:toggle', open: false });
    await app.until((x) => x.memory === null, 'fechado');
    expect(await sheetBounds()).toBeNull();
    await sleep(2500); // nenhum relatório novo chega
    expect((await app.state()).memory).toBeNull();
  });
});
