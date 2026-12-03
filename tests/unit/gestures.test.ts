// Gestos do mouse: reconhecimento dos traços e convivência com o menu de contexto.
import { describe, expect, it } from 'vitest';
import { GESTURES, GestureTracker, gestureAction, type MouseLike } from '../../src/main/gestures';

const R = ['rightbuttondown'];
function draw(t: GestureTracker, points: [number, number][]) {
  const out = [t.feed({ type: 'mouseDown', button: 'right', ...xy(points[0]) })];
  for (const p of points.slice(1)) out.push(t.feed({ type: 'mouseMove', modifiers: R, ...xy(p) }));
  const last = points.at(-1)!;
  out.push(t.feed({ type: 'mouseUp', button: 'right', ...xy(last) }));
  return out;
}
const xy = ([x, y]: [number, number]) => ({ x, y });
/** Linha reta de a até b em passos de 5 px (como o mouse de verdade). */
function line(a: [number, number], b: [number, number]): [number, number][] {
  const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 5));
  return Array.from({ length: n }, (_, i) => [a[0] + ((b[0] - a[0]) * (i + 1)) / n, a[1] + ((b[1] - a[1]) * (i + 1)) / n]);
}

describe('GestureTracker', () => {
  it('← volta, → avança, ↑↓ recarrega, ↓→ fecha a aba', () => {
    expect(draw(new GestureTracker(), [[300, 300], ...line([300, 300], [180, 305])]).at(-1)).toEqual({ kind: 'done', strokes: 'L', action: 'back' });
    expect(draw(new GestureTracker(), [[300, 300], ...line([300, 300], [420, 290])]).at(-1)).toMatchObject({ action: 'forward' });
    expect(draw(new GestureTracker(), [[300, 300], ...line([300, 300], [300, 200]), ...line([300, 200], [302, 320])]).at(-1))
      .toMatchObject({ strokes: 'UD', action: 'reload' });
    expect(draw(new GestureTracker(), [[300, 300], ...line([300, 300], [300, 400]), ...line([300, 400], [420, 400])]).at(-1))
      .toMatchObject({ strokes: 'DR', action: 'close-tab' });
  });

  it('tremida pequena é clique direito (menu), não gesto', () => {
    const out = draw(new GestureTracker(), [[300, 300], [304, 302], [306, 298]]);
    expect(out.every((r) => r.kind === 'pass' || r.kind === 'click')).toBe(true);
    expect(out.at(-1)).toEqual({ kind: 'click' });
  });

  it('durante o gesto a página não recebe o movimento; antes de começar, recebe', () => {
    const t = new GestureTracker();
    t.feed({ type: 'mouseDown', button: 'right', x: 0, y: 0 });
    expect(t.pressing).toBe(true);
    expect(t.feed({ type: 'mouseMove', modifiers: R, x: 5, y: 0 })).toEqual({ kind: 'pass' });
    expect(t.feed({ type: 'mouseMove', modifiers: R, x: 40, y: 0 })).toEqual({ kind: 'consume' });
  });

  it('rabisco ou gesto sem ação: cancela o menu, não faz nada', () => {
    const zigzag: [number, number][] = [[0, 0], ...line([0, 0], [60, 0]), ...line([60, 0], [60, 60]), ...line([60, 60], [0, 60]), ...line([0, 60], [0, 0]), ...line([0, 0], [60, 0])];
    expect(draw(new GestureTracker(), zigzag).at(-1)).toMatchObject({ kind: 'done', action: null });
    expect(draw(new GestureTracker(), [[0, 0], ...line([0, 0], [-60, 0]), ...line([-60, 0], [-60, -60])]).at(-1)).toMatchObject({ strokes: 'LU', action: null });
  });

  it('menu que chega logo depois do gesto (Windows) é ignorado', () => {
    let now = 1000;
    const t = new GestureTracker(() => now);
    draw(t, [[0, 0], ...line([0, 0], [-80, 0])]);
    expect(t.justGestured()).toBe(true);
    now += 1000;
    expect(t.justGestured()).toBe(false);
  });

  it('soltou fora da página (movimento sem o botão): o gesto acaba sem ação', () => {
    const t = new GestureTracker();
    t.feed({ type: 'mouseDown', button: 'right', x: 0, y: 0 });
    t.feed({ type: 'mouseMove', modifiers: R, x: -60, y: 0 });
    expect(t.feed({ type: 'mouseMove', modifiers: [], x: -70, y: 0 } as MouseLike)).toEqual({ kind: 'pass' });
    expect(t.pressing).toBe(false);
  });

  it('cada gesto da lista é único e tem ação', () => {
    expect(new Set(GESTURES.map((g) => g.strokes)).size).toBe(GESTURES.length);
    for (const g of GESTURES) expect(gestureAction(g.strokes)).toBe(g.action);
  });
});
