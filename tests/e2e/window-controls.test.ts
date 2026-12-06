// Sem a barra de título do sistema: as bolinhas no canto direito da barra de cima (amarela minimiza, verde maximiza, vermelha fecha).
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
  it('janela sem moldura; bolinhas no canto direito da barra de cima (de ponta a ponta), que arrasta a janela', async () => {
    const r = await app.ui.eval<{ order: string[]; right: number; width: number; top: number; parent: string; drag: string; dots: string; address: string; tabsDrag: string }>(`(() => {
      const c = document.getElementById('window-controls'); const n = document.getElementById('navbar');
      const cr = c.getBoundingClientRect();
      return { order: [...c.children].map((b) => b.id), right: cr.right, width: innerWidth, top: cr.top, parent: c.parentElement.id,
        drag: getComputedStyle(n).getPropertyValue('app-region'), dots: getComputedStyle(c).getPropertyValue('app-region'),
        address: getComputedStyle(document.getElementById('address-box')).getPropertyValue('app-region'),
        tabsDrag: getComputedStyle(document.getElementById('toolbar')).getPropertyValue('app-region') }; })()`);
    expect(r.order).toEqual(['win-min', 'win-max', 'win-close']);
    expect(r.parent).toBe('navbar');
    expect(r.width - r.right).toBeLessThan(20); // a barra vai até a borda direita (por cima da coluna da direita)
    expect(r.top).toBeLessThan(40);
    expect(r).toMatchObject({ drag: 'drag', dots: 'no-drag', address: 'no-drag', tabsDrag: 'drag' });
    // Nada da coluna da direita fica acima da barra de cima.
    expect(await app.ui.eval<boolean>(`document.getElementById('panel-rail').getBoundingClientRect().top >= document.getElementById('navbar').getBoundingClientRect().bottom`)).toBe(true);
  });

  // Regressão: os símbolos ficavam fora do centro (a fileira caía em meio pixel e o ícone menor que a
  // bolinha arredondava para um lado).
  it('símbolo centrado em cada bolinha, em pixel inteiro', async () => {
    const boxes = await app.ui.eval<number[][]>(`[...document.querySelectorAll('.win-dot')].map((b) => {
      const a = b.getBoundingClientRect(), s = b.querySelector('svg').getBoundingClientRect();
      return [a.x, a.y, a.width, a.height, s.x, s.y, s.width, s.height];
    })`);
    expect(boxes).toHaveLength(3);
    for (const [x, y, w, h, sx, sy, sw, sh] of boxes) {
      expect([sx, sy, sw, sh]).toEqual([x, y, w, h]);
      expect(Number.isInteger(x) && Number.isInteger(y)).toBe(true);
    }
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
