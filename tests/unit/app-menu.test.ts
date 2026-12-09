import { describe, expect, it, vi } from 'vitest';
import { acceleratorLabel, BACK_ID, buildMenuModel } from '../../src/main/app-menu';
import { contextMenuBounds, popoverHeight, POPOVER_SEP, POPOVER_WIDTH_DENSE } from '../../src/main/popover';

describe('menus no estilo do Apollo', () => {
  it('converte o menu do Electron: divisórias limpas, desativado, ✓, atalho, invisível some', () => {
    const fechar = vi.fn();
    const m = buildMenuModel([
      { type: 'separator' },
      { label: 'Fechar', accelerator: 'CmdOrCtrl+W', click: fechar },
      { type: 'separator' },
      { type: 'separator' },
      { label: 'Sempre ativa', type: 'checkbox', checked: true, click: () => {} },
      { label: 'Oculto', visible: false },
      { label: 'Sem ação', enabled: false },
      { type: 'separator' },
    ], () => null, false);
    const top = m.levels.get('')!.items;
    expect(top.map((i) => (i.separator ? '—' : i.label))).toEqual(['Fechar', '—', 'Sempre ativa', 'Sem ação']);
    expect(top[0].hint).toBe('Ctrl+W');
    expect(top[2].checked).toBe(true);
    expect(top[3].disabled).toBe(true);
    m.actions.get(top[0].id)!();
    expect(fechar).toHaveBeenCalledOnce();
  });

  it('submenu abre no lugar, com "Voltar" para o nível de cima', () => {
    const verde = vi.fn();
    const m = buildMenuModel([{ label: 'Mover para o grupo', submenu: [{ label: 'Verde', click: verde }, { label: 'Azul', click: () => {} }] }]);
    const row = m.levels.get('')!.items[0];
    expect(row.submenu).toBe(true);
    const sub = m.levels.get(row.id)!;
    expect(sub.title).toBe('Mover para o grupo');
    expect(sub.items.map((i) => i.id === BACK_ID ? 'voltar' : i.label)).toEqual(['voltar', 'Verde', 'Azul']);
    expect(m.parents.get(row.id)).toBe('');
    m.actions.get(sub.items[1].id)!();
    expect(verde).toHaveBeenCalled();
  });

  it('ícones viram imagem; "&" de atalho de menu some', () => {
    const m = buildMenuModel([{ label: 'Salvar && sair', icon: 'IMG' as never }], (i) => (i === 'IMG' ? 'data:image/png;base64,x' : null));
    expect(m.levels.get('')!.items[0]).toMatchObject({ label: 'Salvar & sair', icon: { kind: 'img', src: 'data:image/png;base64,x' } });
  });

  it('atalhos no Mac com símbolos', () => {
    expect(acceleratorLabel('CmdOrCtrl+Shift+T', true)).toBe('⌘⇧T');
    expect(acceleratorLabel('CmdOrCtrl+Shift+T', false)).toBe('Ctrl+Shift+T');
  });

  it('posição: abre para baixo e à direita do clique; sem espaço, vira; maior que a janela, encolhe', () => {
    const items = [{ id: 'a', label: 'A' }, { id: 's', label: '', separator: true }, { id: 'b', label: 'B' }];
    const h = popoverHeight(items, false, true);
    expect(h).toBe(30 * 2 + POPOVER_SEP + 16 + 2);
    const win = { width: 1000, height: 700 };
    expect(contextMenuBounds({ x: 100, y: 100 }, items, false, win)).toEqual({ x: 100, y: 100, width: POPOVER_WIDTH_DENSE, height: h });
    expect(contextMenuBounds({ x: 900, y: 690 }, items, false, win)).toEqual({ x: 900 - POPOVER_WIDTH_DENSE, y: 690 - h, width: POPOVER_WIDTH_DENSE, height: h });
    const many = Array.from({ length: 50 }, (_, i) => ({ id: `i${i}`, label: 'x' }));
    expect(contextMenuBounds({ x: 10, y: 300 }, many, false, win)).toMatchObject({ y: 0, height: 700 });
  });
});
