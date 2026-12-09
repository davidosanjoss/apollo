import { describe, expect, it } from 'vitest';
import { clampRatio, joinSpread, parseSplits, partnersOf, SPLIT_ACTIVE_BAR, SPLIT_GAP, SPLIT_JOIN_MS, SPLIT_JOIN_SPREAD, splitBounds, splitCells, splitDividers, type Split } from '../../src/main/split';
import { splitCandidate } from '../../src/renderer/palette';

const area = { x: 100, y: 50, width: 1006, height: 806 };
const sp = (tabs: string[], over: Partial<Split> = {}): Split => ({ tabs, ratio: 0.5, rowRatio: 0.5, layout: 'columns', ...over });
const s = sp(['esq', 'dir']);

describe('tela dividida', () => {
  it('duas partes com a divisória no meio; a ativa deixa a faixa do topo', () => {
    const b = splitBounds(area, s, 'esq');
    expect(b.get('esq')).toEqual({ x: 100, y: 50 + SPLIT_ACTIVE_BAR, width: 500, height: 806 - SPLIT_ACTIVE_BAR });
    expect(b.get('dir')).toEqual({ x: 100 + 500 + SPLIT_GAP, y: 50, width: 500, height: 806 });
  });

  it('proporção respeitada e limitada (15–85%)', () => {
    expect(splitBounds(area, { ...s, ratio: 0.3 }, 'dir').get('esq')!.width).toBe(300);
    expect(clampRatio(0.99)).toBe(0.85);
    expect(clampRatio(Number.NaN)).toBe(0.5);
  });

  it('3 e 4 colunas iguais, sem sobra; só a divisória de 2 colunas é arrastável', () => {
    const c3 = splitCells(area, sp(['a', 'b', 'c']));
    expect(c3.map((c) => c.width)).toEqual([331, 331, 332]);
    expect(c3[2].x + c3[2].width).toBe(area.x + area.width);
    expect(splitDividers(area, sp(['a', 'b', 'c'])).map((d) => d.drag)).toEqual([null, null]);
    expect(splitDividers(area, s).map((d) => d.drag)).toEqual(['ratio']);
    expect(splitCells(area, sp(['a', 'b', 'c', 'd']))).toHaveLength(4);
  });

  it('grade com 3: uma à esquerda, duas empilhadas à direita', () => {
    const [a, b, c] = splitCells(area, sp(['a', 'b', 'c'], { layout: 'grid', rowRatio: 0.25 }));
    expect(a).toEqual({ x: 100, y: 50, width: 500, height: 806 });
    expect(b).toEqual({ x: 606, y: 50, width: 500, height: 200 });
    expect(c).toEqual({ x: 606, y: 256, width: 500, height: 600 });
    const [v, h] = splitDividers(area, sp(['a', 'b', 'c'], { layout: 'grid', rowRatio: 0.25 }));
    expect(v).toMatchObject({ axis: 'x', drag: 'ratio', x: 600, height: 806 });
    expect(h).toMatchObject({ axis: 'y', drag: 'rowRatio', x: 606, y: 250, width: 500 }); // só na coluna da direita
  });

  it('grade com 4: 2×2, divisória horizontal na largura toda', () => {
    const g = sp(['a', 'b', 'c', 'd'], { layout: 'grid' });
    const cells = splitCells(area, g);
    expect(cells.map((c) => [c.x, c.y])).toEqual([[100, 50], [606, 50], [100, 456], [606, 456]]);
    expect(cells.every((c) => c.width === 500 && c.height === 400)).toBe(true);
    expect(splitDividers(area, g)[1]).toMatchObject({ x: 100, width: 1006, y: 450 });
    // Grade com 2 abas é só colunas.
    expect(splitCells(area, { ...s, layout: 'grid' })).toEqual(splitCells(area, s));
  });

  it('partes, candidata da próxima aba e estado salvo (inclui o formato antigo do par)', () => {
    expect(partnersOf(sp(['a', 'b', 'c']), 'b')).toEqual(['a', 'c']);
    expect(partnersOf(s, 'outra')).toEqual([]);
    expect(partnersOf(undefined, 'esq')).toEqual([]);
    const tabs = ['1', '2', '3', '4', '5'].map((id) => ({ id }));
    expect(splitCandidate({ tabs } as never, '3', [])).toBe('2'); // a anterior
    expect(splitCandidate({ tabs } as never, '3', ['2'])).toBe('4'); // depois as seguintes
    expect(splitCandidate({ tabs } as never, '1', [])).toBe('2');
    expect(splitCandidate({ tabs: [{ id: '1' }] } as never, '1', [])).toBeNull();
    expect(parseSplits('{"w":{"a":"x","b":"y","ratio":2},"v":{"a":"z","b":"z"},"u":null}'))
      .toEqual({ w: { tabs: ['x', 'y'], ratio: 0.85, rowRatio: 0.5, layout: 'columns' } });
    expect(parseSplits('{"w":{"tabs":["a","b","c"],"ratio":0.4,"rowRatio":0.3,"layout":"grid"},"x":{"tabs":["a","b","c","d","e"]}}'))
      .toEqual({ w: { tabs: ['a', 'b', 'c'], ratio: 0.4, rowRatio: 0.3, layout: 'grid' } });
    expect(parseSplits('lixo')).toEqual({});
  });

  it('ao abrir, as partes começam afastadas e se juntam (as bordas de fora ficam paradas)', () => {
    expect(joinSpread(0)).toBe(SPLIT_JOIN_SPREAD);
    expect(joinSpread(SPLIT_JOIN_MS / 2)).toBeLessThan(SPLIT_JOIN_SPREAD / 2); // desacelera no fim
    expect(joinSpread(SPLIT_JOIN_MS)).toBe(0);
    expect(joinSpread(SPLIT_JOIN_MS * 3)).toBe(0);
    const b = splitBounds(area, s, 'dir', 20);
    expect(b.get('esq')!.width).toBe(480);
    expect(b.get('dir')!.x).toBe(100 + 500 + SPLIT_GAP + 20);
    expect(b.get('dir')!.x + b.get('dir')!.width).toBe(area.x + area.width);
    // Afastamento maior que a parte estreita não inverte nada.
    const n = splitBounds({ ...area, width: 60 }, s, 'esq', 500);
    expect([...n.values()].every((r) => r.width >= 0 && r.height >= 0)).toBe(true);
    // Grade: a de cima à direita afasta para a esquerda e para baixo.
    const g = splitBounds(area, sp(['a', 'b', 'c'], { layout: 'grid' }), 'a', 10).get('b')!;
    expect(g).toMatchObject({ x: 616, y: 50, width: 490 });
  });
});
