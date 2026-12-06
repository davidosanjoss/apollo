import { describe, expect, it } from 'vitest';
import { clampRatio, joinSpread, parseSplits, partnerOf, SPLIT_ACTIVE_BAR, SPLIT_GAP, SPLIT_JOIN_MS, SPLIT_JOIN_SPREAD, splitBounds } from '../../src/main/split';

const area = { x: 100, y: 50, width: 1006, height: 800 };
const s = { a: 'esq', b: 'dir', ratio: 0.5 };

describe('tela dividida', () => {
  it('metades com a divisória no meio; a ativa deixa a faixa do topo', () => {
    const b = splitBounds(area, s, 'esq');
    expect(b.a).toEqual({ x: 100, y: 50 + SPLIT_ACTIVE_BAR, width: 500, height: 800 - SPLIT_ACTIVE_BAR });
    expect(b.b).toEqual({ x: 100 + 500 + SPLIT_GAP, y: 50, width: 500, height: 800 });
  });

  it('proporção respeitada e limitada (15–85%)', () => {
    expect(splitBounds(area, { ...s, ratio: 0.3 }, 'dir').a.width).toBe(300);
    expect(clampRatio(0.99)).toBe(0.85);
    expect(clampRatio(Number.NaN)).toBe(0.5);
  });

  it('par e estado salvo (inválidos ficam de fora)', () => {
    expect(partnerOf(s, 'esq')).toBe('dir');
    expect(partnerOf(s, 'outra')).toBeNull();
    expect(partnerOf(undefined, 'esq')).toBeNull();
    expect(parseSplits('{"w":{"a":"x","b":"y","ratio":2},"v":{"a":"z","b":"z"},"u":null}')).toEqual({ w: { a: 'x', b: 'y', ratio: 0.85 } });
    expect(parseSplits('lixo')).toEqual({});
  });

  it('ao abrir, as metades começam afastadas e se juntam (o vão volta ao normal no fim)', () => {
    expect(joinSpread(0)).toBe(SPLIT_JOIN_SPREAD);
    expect(joinSpread(SPLIT_JOIN_MS / 2)).toBeLessThan(SPLIT_JOIN_SPREAD / 2); // desacelera no fim
    expect(joinSpread(SPLIT_JOIN_MS)).toBe(0);
    expect(joinSpread(SPLIT_JOIN_MS * 3)).toBe(0);
    const b = splitBounds(area, s, 'dir', 20);
    expect(b.a.width).toBe(480);
    expect(b.b.x).toBe(100 + 500 + SPLIT_GAP + 20);
    expect(b.b.x + b.b.width).toBe(area.x + area.width); // borda de fora parada: só o vão do meio muda
    // Afastamento maior que a metade estreita não inverte nada.
    const n = splitBounds({ ...area, width: 60 }, s, 'esq', 500);
    expect(n.a.width).toBeGreaterThanOrEqual(0);
    expect(n.b.width).toBeGreaterThanOrEqual(0);
  });
});
