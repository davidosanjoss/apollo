// Aparência do Apollo (Configurações → Aparência): seguir o sistema, claro, escuro ou personalizado.
// O personalizado parte do claro ou do escuro e troca a cor de destaque e o tom do fundo; o resto da
// paleta sai dessas duas cores. Puro (testável): usado pelo processo principal e pela interface.

export type ThemeMode = 'system' | 'light' | 'dark' | 'custom';
export interface Appearance {
  theme: ThemeMode;
  custom: { base: 'light' | 'dark'; accent: string; tint: string };
}

export const ACCENT_PRESETS = ['#2f6feb', '#7c5ce0', '#db61a2', '#e5534b', '#e0742b', '#d9a520', '#2e9e5b', '#1f9aa8'] as const;
export const TINT_PRESETS = ['#8a8f98', '#4c8bf5', '#a371f7', '#db61a2', '#e0742b', '#d9a520', '#3fb950', '#39c5cf'] as const;

export const DEFAULT_APPEARANCE: Appearance = { theme: 'system', custom: { base: 'light', accent: ACCENT_PRESETS[0], tint: TINT_PRESETS[0] } };

const HEX = /^#[0-9a-f]{6}$/i;
const MODES: ThemeMode[] = ['system', 'light', 'dark', 'custom'];

/** Lê o que foi salvo (ou veio da interface); o que não vale volta ao padrão. */
export function parseAppearance(raw: unknown): Appearance {
  let v = raw;
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch { v = null; } }
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const c = (o.custom && typeof o.custom === 'object' ? o.custom : {}) as Record<string, unknown>;
  const d = DEFAULT_APPEARANCE;
  return {
    theme: MODES.includes(o.theme as ThemeMode) ? (o.theme as ThemeMode) : d.theme,
    custom: {
      base: c.base === 'dark' ? 'dark' : 'light',
      accent: typeof c.accent === 'string' && HEX.test(c.accent) ? c.accent.toLowerCase() : d.custom.accent,
      tint: typeof c.tint === 'string' && HEX.test(c.tint) ? c.tint.toLowerCase() : d.custom.tint,
    },
  };
}

/** O que o Electron usa para claro/escuro (nativeTheme.themeSource). */
export function themeSource(a: Appearance): 'system' | 'light' | 'dark' {
  return a.theme === 'custom' ? a.custom.base : a.theme;
}

const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
/** Mistura `amount` (0–1) de `b` em `a`. */
export function mix(a: string, b: string, amount: number): string {
  const [x, y] = [rgb(a), rgb(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * amount).toString(16).padStart(2, '0')).join('')}`;
}

// As bases são as mesmas do tema claro e do escuro (src/renderer/styles.css).
const BASE = {
  light: { bg: '#f4f4f2', side: '#ededea', panel: '#fbfbfa', 'panel-2': '#ececea', page: '#ffffff', pop: '#ffffff', line: '#e2e2df', sel: '#e0e0dc', off: '#d3d4d0' },
  dark: { bg: '#1b1c1f', side: '#202125', panel: '#26272b', 'panel-2': '#34353a', page: '#1e1f22', pop: '#2a2b30', line: '#3a3b41', sel: '#33353b', off: '#55565c' },
} as const;
// Quanto do tom entra em cada superfície: mais nas barras, quase nada onde se lê.
const TINT_AMOUNT: Record<keyof typeof BASE.light, number> = { bg: 0.1, side: 0.16, panel: 0.06, 'panel-2': 0.12, page: 0, pop: 0.03, line: 0.14, sel: 0.22, off: 0.2 };

/**
 * Variáveis de cor do tema personalizado (null nos outros temas). As da interface
 * (`--bg`, `--side`…) e as das janelas por cima da página (`--soft`, `--hover`, `--tint`).
 */
export function customPalette(a: Appearance): Record<string, string> | null {
  if (a.theme !== 'custom') return null;
  const { base, accent, tint } = a.custom;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(BASE[base])) out[`--${k}`] = mix(v, tint, TINT_AMOUNT[k as keyof typeof TINT_AMOUNT]);
  out['--accent'] = accent;
  out['--soft'] = out['--panel-2'];
  out['--hover'] = mix(out['--pop'], tint, base === 'light' ? 0.08 : 0.12);
  out['--tint'] = mix(out['--pop'], accent, base === 'light' ? 0.12 : 0.22);
  return out;
}

/** As mesmas variáveis como CSS, para as páginas internas (folhas, menus por cima da página). */
export function customCss(a: Appearance): string {
  const p = customPalette(a);
  if (!p) return '';
  // html:root ganha do :root (e do @media escuro) das próprias páginas.
  return `html:root { ${Object.entries(p).map(([k, v]) => `${k}: ${v};`).join(' ')} }`;
}
