// Captura de página: recorte, tamanho para a IA, nome do arquivo, atalho e menu.
import { describe, expect, it } from 'vitest';
import { captureFileName, clampRect, fitSize } from '../../src/main/capture';
import { shortcutFor } from '../../src/main/shortcuts';
import { buildContextMenu, type ContextInfo } from '../../src/main/context-menu';

const key = (k: string, mods: Partial<{ control: boolean; shift: boolean; alt: boolean }> = {}) =>
  ({ type: 'keyDown', key: k, control: false, meta: false, shift: false, alt: false, ...mods });

describe('captura', () => {
  it('clampRect: recorte dentro da imagem, inteiro', () => {
    expect(clampRect({ x: 10.4, y: 5, width: 100, height: 50 }, { width: 80, height: 40 })).toEqual({ x: 10, y: 5, width: 70, height: 35 });
    expect(clampRect({ x: 200, y: 0, width: 10, height: 10 }, { width: 80, height: 40 })).toEqual({ x: 79, y: 0, width: 1, height: 10 });
    expect(clampRect({ x: 0, y: 0, width: 0, height: 10 }, { width: 80, height: 40 })).toBeNull();
  });

  it('fitSize: lado maior até o limite dos provedores, sem aumentar', () => {
    expect(fitSize(1920, 16000)).toEqual({ width: 948, height: 7900 });
    expect(fitSize(800, 600)).toEqual({ width: 800, height: 600 });
  });

  it('nome do arquivo com data e hora', () => {
    expect(captureFileName(new Date(2026, 11, 2, 9, 5, 7))).toBe('Captura 2026-12-02 09.05.07.png');
  });

  it('Ctrl+Shift+S captura (como no Firefox); Ctrl+S não', () => {
    expect(shortcutFor(key('S', { control: true, shift: true }))).toBe('capture');
    expect(shortcutFor(key('s', { control: true }))).toBeNull();
  });
});

const info = (p: Partial<ContextInfo> = {}): ContextInfo => ({
  linkURL: '', linkText: '', srcURL: '', mediaType: 'none', selectionText: '', isEditable: false, misspelledWord: '',
  dictionarySuggestions: [], editFlags: { canUndo: false, canRedo: false, canCut: false, canCopy: false, canPaste: false, canSelectAll: false }, ...p,
});
const labels = (items: ReturnType<typeof buildContextMenu>) => items.flatMap((i) => (i.type === 'item' ? [i.label] : []));

describe('menu de contexto', () => {
  const base = { canGoBack: false, canGoForward: false, vaultUnlocked: false, darkOn: false };

  it('na página de uma aba: capturar e perguntar à IA', () => {
    const l = labels(buildContextMenu(info(), { ...base, tab: true }));
    expect(l).toContain('Capturar página…');
    expect(l).toContain('Perguntar à IA sobre esta página');
  });

  it('com texto selecionado: perguntar à IA sobre o trecho', () => {
    const items = buildContextMenu(info({ selectionText: '  trecho  ' }), { ...base, tab: true });
    const it = items.find((i) => i.type === 'item' && i.label === 'Perguntar à IA sobre o trecho');
    expect(it && it.type === 'item' && it.action).toEqual({ kind: 'ai-selection', text: 'trecho' });
  });

  it('em painel lateral (não é a aba ativa): sem IA nem captura', () => {
    const l = labels(buildContextMenu(info({ selectionText: 'x' }), { ...base, tab: false }));
    expect(l.some((x) => /IA|Capturar/.test(x))).toBe(false);
  });
});
