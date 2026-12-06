// Sem a barra de título do sistema: as bolinhas da linha das abas minimizam, maximizam e fecham.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Apollo, tempProfile, waitFor, type Cdp } from './harness';

let app: Apollo;
let profile: ReturnType<typeof tempProfile>;
let main: Cdp;

beforeAll(async () => {
  profile = tempProfile();
  app = await Apollo.launch(profile.dir, { APOLLO_TEST_HOOKS: '1' });
  main = await app.main();
});
afterAll(async () => {
  await app?.quit();
  profile?.cleanup();
});

const win = (expr: string) => main.eval(`(() => { const w = globalThis.__apolloTest.browser.win; return ${expr}; })()`);

describe('bolinhas da janela', () => {
  it('janela sem moldura; bolinhas no fim da linha das abas, que arrasta a janela', async () => {
    const r = await app.ui.eval<{ order: string[]; right: number; width: number; drag: string; dots: string; tabs: string }>(`(() => {
      const c = document.getElementById('window-controls'); const t = document.getElementById('toolbar');
      return { order: [...c.children].map((b) => b.id), right: c.getBoundingClientRect().right, width: innerWidth,
        drag: getComputedStyle(t).getPropertyValue('app-region'), dots: getComputedStyle(c).getPropertyValue('app-region'),
        tabs: getComputedStyle(document.getElementById('tabs')).getPropertyValue('app-region') }; })()`);
    expect(r.order).toEqual(['win-min', 'win-max', 'win-close']);
    expect(r.width - r.right).toBeLessThan(10);
    expect(r).toMatchObject({ drag: 'drag', dots: 'no-drag', tabs: 'no-drag' });
  });

  it('verde maximiza e restaura; amarela minimiza', async () => {
    await app.ui.mouseClick('#win-max');
    await waitFor(() => win('w.isMaximized()'), 'maximizada');
    await app.ui.mouseClick('#win-max');
    await waitFor(async () => !(await win('w.isMaximized()')), 'restaurada');
    await app.ui.mouseClick('#win-min');
    await waitFor(() => win('w.isMinimized()'), 'minimizada');
    await win('(w.restore(), true)');
  });

  it('vermelha fecha a janela', async () => {
    await main.eval(`(() => { globalThis.__closed = false; globalThis.__apolloTest.browser.win.once('close', (e) => { e.preventDefault(); globalThis.__closed = true; }); return true; })()`);
    await app.ui.mouseClick('#win-close');
    await waitFor(() => main.eval<boolean>('globalThis.__closed'), 'pediu para fechar');
  });
});
