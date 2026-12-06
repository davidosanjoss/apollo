// Configurações → Aparência: tema do sistema, claro, escuro ou personalizado.
import { describe, expect, it } from 'vitest';
import { customCss, customPalette, DEFAULT_APPEARANCE, mix, parseAppearance, themeSource } from '../../src/shared/appearance';

describe('parseAppearance', () => {
  it('sem nada salvo: segue o sistema', () => {
    expect(parseAppearance(null)).toEqual(DEFAULT_APPEARANCE);
    expect(parseAppearance('lixo')).toEqual(DEFAULT_APPEARANCE);
  });
  it('lê o salvo (texto JSON) e descarta o que não vale', () => {
    expect(parseAppearance(JSON.stringify({ theme: 'custom', custom: { base: 'dark', accent: '#AA00FF', tint: '#3fb950' } })))
      .toEqual({ theme: 'custom', custom: { base: 'dark', accent: '#aa00ff', tint: '#3fb950' } });
    // Segurança: a cor vai para CSS; só #rrggbb entra (nada de "red; background: url(...)").
    expect(parseAppearance({ theme: 'neon', custom: { base: 'x', accent: 'red; background: url(x)', tint: '#12' } })).toEqual(DEFAULT_APPEARANCE);
  });
});

describe('themeSource', () => {
  it('personalizado usa a base escolhida; os outros vão direto', () => {
    expect(themeSource({ ...DEFAULT_APPEARANCE, theme: 'dark' })).toBe('dark');
    expect(themeSource({ ...DEFAULT_APPEARANCE, theme: 'system' })).toBe('system');
    expect(themeSource({ theme: 'custom', custom: { base: 'dark', accent: '#2f6feb', tint: '#8a8f98' } })).toBe('dark');
  });
});

describe('customPalette', () => {
  it('só no personalizado', () => {
    expect(customPalette({ ...DEFAULT_APPEARANCE, theme: 'light' })).toBeNull();
    expect(customCss({ ...DEFAULT_APPEARANCE, theme: 'dark' })).toBe('');
  });
  it('destaque como escolhido; o tom entra mais nas barras e nada na área da página', () => {
    const p = customPalette({ theme: 'custom', custom: { base: 'light', accent: '#db61a2', tint: '#3fb950' } })!;
    expect(p['--accent']).toBe('#db61a2');
    expect(p['--page']).toBe('#ffffff');
    expect(p['--side']).toBe(mix('#ededea', '#3fb950', 0.16));
    expect(p['--side']).not.toBe('#ededea');
    expect(customCss({ theme: 'custom', custom: { base: 'light', accent: '#db61a2', tint: '#3fb950' } })).toMatch(/^html:root \{ .*--accent: #db61a2;/);
  });
  it('base escura parte das cores do escuro', () => {
    const p = customPalette({ theme: 'custom', custom: { base: 'dark', accent: '#2f6feb', tint: '#8a8f98' } })!;
    expect(p['--page']).toBe('#1e1f22');
  });
});

describe('mix', () => {
  it('0 = a primeira, 1 = a segunda', () => {
    expect(mix('#000000', '#ffffff', 0)).toBe('#000000');
    expect(mix('#000000', '#ffffff', 1)).toBe('#ffffff');
    expect(mix('#000000', '#ffffff', 0.5)).toBe('#808080');
  });
});
