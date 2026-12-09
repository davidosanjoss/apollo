// Tela dividida (puro): de 2 a 4 abas por workspace, em colunas ou em grade, e a geometria
// de cada parte. Grade: com 3 abas, uma à esquerda e duas empilhadas à direita; com 4, 2×2.

export type SplitLayout = 'columns' | 'grid';

export interface Split {
  /** Abas na ordem das partes (colunas: esquerda → direita; grade: linha a linha). */
  tabs: string[];
  /** Posição da divisória vertical (fração da largura, 0,15–0,85). Colunas: só com 2 abas. */
  ratio: number;
  /** Posição da divisória horizontal da grade (fração da altura). */
  rowRatio: number;
  layout: SplitLayout;
}

export const SPLIT_MAX = 4;
export const SPLIT_GAP = 6; // divisória desenhada pela interface
export const SPLIT_ACTIVE_BAR = 3; // faixa no topo da parte ativa
export const clampRatio = (r: number) => Math.min(0.85, Math.max(0.15, Number.isFinite(r) ? r : 0.5));

export const inSplit = (s: Split | undefined | null, tabId: string | null | undefined): boolean => Boolean(s && tabId && s.tabs.includes(tabId));

/** As outras abas da divisão de `tabId` (vazio se ela não está numa divisão). */
export const partnersOf = (s: Split | undefined, tabId: string): string[] =>
  s && s.tabs.includes(tabId) ? s.tabs.filter((t) => t !== tabId) : [];

/** Grade só faz diferença com 3 ou 4 abas. */
export const isGrid = (s: Split) => s.layout === 'grid' && s.tabs.length >= 3;

export interface Rect { x: number; y: number; width: number; height: number }

/** Animação ao abrir a tela dividida: as partes começam afastadas e se juntam. */
export const SPLIT_JOIN_MS = 450;
export const SPLIT_JOIN_SPREAD = 36;
/** Quanto cada parte ainda está afastada (px) no instante `elapsed` da animação (desacelera no fim). */
export function joinSpread(elapsed: number): number {
  const t = Math.min(1, Math.max(0, elapsed / SPLIT_JOIN_MS));
  return Math.round(SPLIT_JOIN_SPREAD * (1 - t) ** 3);
}

/** Larguras de `n` colunas que somam `usable` (2 colunas: pela proporção; mais: iguais). */
function columnWidths(usable: number, n: number, ratio: number): number[] {
  if (n === 2) { const wa = Math.round(usable * clampRatio(ratio)); return [wa, usable - wa]; }
  const base = Math.floor(usable / n);
  return Array.from({ length: n }, (_, i) => (i < n - 1 ? base : usable - base * (n - 1)));
}

/** Retângulos das partes (sem faixa nem afastamento), na ordem de `s.tabs`. */
export function splitCells(area: Rect, s: Split): Rect[] {
  const n = s.tabs.length;
  if (!isGrid(s)) {
    const ws = columnWidths(Math.max(0, area.width - SPLIT_GAP * (n - 1)), n, s.ratio);
    let x = area.x;
    return ws.map((w) => { const r = { x, y: area.y, width: w, height: area.height }; x += w + SPLIT_GAP; return r; });
  }
  const [wl, wr] = columnWidths(Math.max(0, area.width - SPLIT_GAP), 2, s.ratio);
  const [ht, hb] = columnWidths(Math.max(0, area.height - SPLIT_GAP), 2, s.rowRatio);
  const xr = area.x + wl + SPLIT_GAP;
  const yb = area.y + ht + SPLIT_GAP;
  if (n === 3) {
    return [
      { x: area.x, y: area.y, width: wl, height: area.height },
      { x: xr, y: area.y, width: wr, height: ht },
      { x: xr, y: yb, width: wr, height: hb },
    ];
  }
  return [
    { x: area.x, y: area.y, width: wl, height: ht },
    { x: xr, y: area.y, width: wr, height: ht },
    { x: area.x, y: yb, width: wl, height: hb },
    { x: xr, y: yb, width: wr, height: hb },
  ];
}

/** Divisórias desenhadas pela interface. `drag`: o que arrastá-la muda (null: fixa). */
export interface Divider extends Rect { axis: 'x' | 'y'; drag: 'ratio' | 'rowRatio' | null }

export function splitDividers(area: Rect, s: Split): Divider[] {
  const cells = splitCells(area, s);
  if (!isGrid(s)) {
    return cells.slice(0, -1).map((c) => ({ x: c.x + c.width, y: area.y, width: SPLIT_GAP, height: area.height, axis: 'x' as const,
      drag: s.tabs.length === 2 ? 'ratio' as const : null }));
  }
  const v: Divider = { x: cells[0].x + cells[0].width, y: area.y, width: SPLIT_GAP, height: area.height, axis: 'x', drag: 'ratio' };
  const topRight = cells[1];
  const h: Divider = s.tabs.length === 3
    ? { x: topRight.x, y: topRight.y + topRight.height, width: topRight.width, height: SPLIT_GAP, axis: 'y', drag: 'rowRatio' }
    : { x: area.x, y: cells[0].y + cells[0].height, width: area.width, height: SPLIT_GAP, axis: 'y', drag: 'rowRatio' };
  return [v, h];
}

/**
 * Limites de cada parte dentro da área das páginas; a ativa deixa a faixa do topo à mostra.
 * `spread`: afastamento extra (animação de juntar), tirado do lado de cada parte que dá para
 * uma divisória — as bordas de fora ficam paradas.
 */
export function splitBounds(area: Rect, s: Split, activeId: string, spread = 0): Map<string, Rect> {
  const out = new Map<string, Rect>();
  const cells = splitCells(area, s);
  cells.forEach((c, i) => {
    const sp = Math.max(0, Math.min(spread, Math.floor(Math.min(c.width, c.height) / 4)));
    const left = c.x > area.x ? sp : 0;
    const right = c.x + c.width < area.x + area.width ? sp : 0;
    const up = c.y > area.y ? sp : 0;
    const down = c.y + c.height < area.y + area.height ? sp : 0;
    const bar = s.tabs[i] === activeId ? SPLIT_ACTIVE_BAR : 0;
    out.set(s.tabs[i], {
      x: c.x + left, y: c.y + up + bar,
      width: Math.max(0, c.width - left - right), height: Math.max(0, c.height - up - down - bar),
    });
  });
  return out;
}

export function parseSplits(raw: string | null): Record<string, Split> {
  try {
    const v = JSON.parse(raw ?? '{}') as Record<string, Partial<Split> & { a?: unknown; b?: unknown }>;
    const out: Record<string, Split> = {};
    for (const [ws, s] of Object.entries(v)) {
      if (!s || typeof s !== 'object') continue;
      // Formato antigo (até a v1.1): só um par { a, b }.
      const tabs = Array.isArray(s.tabs) ? s.tabs : [s.a, s.b];
      if (!tabs.every((t) => typeof t === 'string') || new Set(tabs).size !== tabs.length || tabs.length < 2 || tabs.length > SPLIT_MAX) continue;
      out[ws] = { tabs: tabs as string[], ratio: clampRatio(s.ratio as number), rowRatio: clampRatio(s.rowRatio as number),
        layout: s.layout === 'grid' ? 'grid' : 'columns' };
    }
    return out;
  } catch {
    return {};
  }
}
