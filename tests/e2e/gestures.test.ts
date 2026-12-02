// Gestos do mouse com o mouse "de verdade" (CDP Input): voltar, recarregar, fechar aba, e o
// clique direito comum ainda abre o menu.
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

async function go(title: string) {
  await app.send({ type: 'tab:navigate', url: `${site.url}/page?title=${title}` });
  await app.until((s) => app.activeTab(s).title === title && !app.activeTab(s).loading, title);
}

/** Botão direito apertado em (x, y), passa pelos pontos (relativos) e solta. */
async function gesture(page: Cdp, path: [number, number][]) {
  let [x, y] = [300, 300];
  await page.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await page.call('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'right', buttons: 2, clickCount: 1 });
  for (const [dx, dy] of path) {
    const steps = Math.max(1, Math.round(Math.hypot(dx, dy) / 8));
    const [sx, sy] = [x, y];
    for (let i = 1; i <= steps; i++) {
      await page.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: sx + (dx * i) / steps, y: sy + (dy * i) / steps, button: 'right', buttons: 2 });
    }
    [x, y] = [sx + dx, sy + dy];
  }
  // Regressão (instável no CI): o gesto age ao soltar o botão; se ele fecha a aba, a conexão
  // com ela pode cair antes da resposta do "soltar". Isso é o próprio gesto funcionando.
  await page.call('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'right', buttons: 0, clickCount: 1 })
    .catch((err: Error) => { if (!/conexão de depuração fechada/.test(err.message)) throw err; });
}
const menuShown = () => main.eval<boolean>(`Boolean(globalThis.__apolloTest.browser.lastPageMenu)`);
const resetMenu = () => main.eval(`globalThis.__apolloTest.browser.lastPageMenu = null; true`);

describe('gestos do mouse', () => {
  it('← volta e → avança, sem abrir o menu', async () => {
    await go('Um');
    await go('Dois');
    const page = await app.page(`${site.url}/page?title=Dois`);
    await resetMenu();
    await gesture(page, [[-120, 0]]);
    await app.until((s) => app.activeTab(s).title === 'Um', 'voltou');
    page.close();
    expect(await menuShown()).toBe(false);

    const back = await app.page(`${site.url}/page?title=Um`);
    await gesture(back, [[120, 0]]);
    await app.until((s) => app.activeTab(s).title === 'Dois', 'avançou');
    back.close();
    expect(await menuShown()).toBe(false);
  });

  it('a página não vê o arrasto nem o soltar do gesto; ↑↓ recarrega', async () => {
    const page = await app.page(`${site.url}/page?title=Dois`);
    await page.eval(`window.seen = []; for (const t of ['mousemove', 'mouseup']) addEventListener(t, (e) => {
      if (t === 'mouseup' || e.buttons & 2) seen.push(t); }); true`);
    await gesture(page, [[-80, 0], [0, -80]]); // ←↑: sem ação
    await new Promise((r) => setTimeout(r, 200));
    // Só o começo (antes dos 14 px que fazem virar gesto) chega à página; o resto e o soltar, não.
    const seen = await page.eval<string[]>('window.seen');
    expect(seen).not.toContain('mouseup');
    expect(seen.length).toBeLessThanOrEqual(2);
    expect(app.activeTab(await app.state()).title).toBe('Dois');

    await gesture(page, [[0, -80], [0, 120]]); // ↑↓
    await waitFor(() => page.eval<boolean>(`window.seen === undefined`).catch(() => false), 'recarregou (página nova)');
    page.close();
  });

  it('↓→ fecha a aba; ↑ reabre', async () => {
    await app.send({ type: 'tab:new' });
    await go('Fechar');
    const n = (await app.state()).tabs.length;
    const page = await app.page(`${site.url}/page?title=Fechar`);
    await gesture(page, [[0, 100], [120, 0]]);
    await app.until((s) => s.tabs.length === n - 1, 'fechou');
    const other = await app.page(`${site.url}/page?title=Dois`);
    await gesture(other, [[0, -100]]);
    await app.until((s) => s.tabs.length === n && app.activeTab(s).url.includes('Fechar'), 'reabriu');
    other.close();
  });

  it('clique direito sem arrastar ainda abre o menu (ao soltar)', async () => {
    await resetMenu();
    const page = await app.page(`${site.url}/page?title=Fechar`);
    await gesture(page, []);
    await waitFor(() => menuShown(), 'menu');
    page.close();
  });

  it('desligado nas configurações: arrastar com o botão direito não faz nada', async () => {
    await app.send({ type: 'settings:gestures', on: false });
    await app.until((s) => !s.settings.gestures, 'desligado');
    const before = (await app.state()).tabs.length;
    const page = await app.page(`${site.url}/page?title=Fechar`);
    await resetMenu();
    await gesture(page, [[0, 100], [120, 0]]);
    await waitFor(() => menuShown(), 'menu normal');
    expect((await app.state()).tabs.length).toBe(before);
    page.close();
    await app.send({ type: 'settings:gestures', on: true });
  });

  it('configurações: caixa ao lado do texto e a lista de gestos', async () => {
    await app.ui.eval(`document.getElementById('settings-btn').click(); true`);
    await app.ui.eval(`document.querySelector('#settings-nav button[data-section=gestures]').click(); true`);
    await waitFor(() => app.ui.eval<boolean>(`!document.querySelector('.settings-section[data-section="gestures"]').hidden`), 'seção');
    // Regressão: a regra das caixas de seleção ainda apontava para #settings-dialog (antigo) e a
    // caixa ficava em cima do texto, em todas as seções das configurações.
    expect(await app.ui.eval<string>(`getComputedStyle(document.getElementById('settings-gestures').closest('label')).flexDirection`)).toBe('row');
    expect(await app.ui.eval<number>(`document.querySelectorAll('#gesture-list tr').length`)).toBe(8);
    await app.ui.eval(`document.getElementById('settings-close').click(); true`);
  });
});
