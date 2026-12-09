// Menus no estilo do Apollo (puro): converte o modelo de menu do Electron (o mesmo que o menu
// nativo usaria) nas linhas do menu por cima da página (popover.ts). Submenus abrem no lugar,
// com uma linha "Voltar"; cada linha clicável ganha um id que leva à ação.
import type { MenuItemConstructorOptions } from 'electron';
import type { PopoverItem } from '../shared/types';

export interface MenuLevel {
  title: string;
  items: PopoverItem[];
}

export interface MenuModel {
  /** Níveis por id ('' = o de cima). */
  levels: Map<string, MenuLevel>;
  /** Ação de cada linha clicável. */
  actions: Map<string, () => void>;
  /** Nível de onde cada submenu veio (para o "Voltar"). */
  parents: Map<string, string>;
}

export const BACK_ID = '__back';
export const BACK_LABEL = 'Voltar';
const CHEVRON_LEFT = 'M15 6l-6 6 6 6';

/** "CmdOrCtrl+Shift+T" → "Ctrl+Shift+T" (no Mac, "⌘⇧T"). */
export function acceleratorLabel(acc: string, mac = process.platform === 'darwin'): string {
  const parts = acc.split('+');
  if (!mac) return parts.map((p) => (/^(CmdOrCtrl|CommandOrControl|Control|Ctrl)$/i.test(p) ? 'Ctrl' : p)).join('+');
  const sym: Record<string, string> = { cmdorctrl: '⌘', commandorcontrol: '⌘', command: '⌘', cmd: '⌘', control: '⌃', ctrl: '⌃', shift: '⇧', alt: '⌥', option: '⌥' };
  return parts.map((p) => sym[p.toLowerCase()] ?? p).join('');
}

/**
 * `iconUrl`: transforma o ícone do item (NativeImage) em endereço de imagem (data:).
 * Itens com visible=false somem; separadores repetidos, no começo ou no fim, também.
 */
export function buildMenuModel(template: MenuItemConstructorOptions[], iconUrl: (icon: unknown) => string | null = () => null,
  mac = process.platform === 'darwin'): MenuModel {
  const model: MenuModel = { levels: new Map(), actions: new Map(), parents: new Map() };
  let next = 0;
  const build = (items: MenuItemConstructorOptions[], levelId: string, title: string, parent: string | null) => {
    const out: PopoverItem[] = [];
    if (parent !== null) out.push({ id: BACK_ID, label: BACK_LABEL, icon: { kind: 'svg', d: CHEVRON_LEFT } });
    for (const it of items) {
      if (it.visible === false) continue;
      if (it.type === 'separator') {
        if (out.length && !out[out.length - 1].separator && out[out.length - 1].id !== BACK_ID) out.push({ id: `sep${next++}`, label: '', separator: true });
        continue;
      }
      const id = `i${next++}`;
      const label = (it.label ?? '').replace(/&(?!&)/g, '').replace(/&&/g, '&');
      const row: PopoverItem = { id, label };
      if (it.enabled === false) row.disabled = true;
      if (it.type === 'checkbox' || it.type === 'radio') row.checked = Boolean(it.checked);
      if (it.accelerator) row.hint = acceleratorLabel(String(it.accelerator), mac);
      else if (it.sublabel) row.hint = it.sublabel;
      if (it.toolTip) row.tooltip = it.toolTip;
      const src = it.icon ? iconUrl(it.icon) : null;
      if (src) row.icon = { kind: 'img', src };
      const sub = Array.isArray(it.submenu) ? it.submenu : null;
      if (sub) {
        row.submenu = true;
        build(sub, id, label, levelId);
      } else if (it.click) {
        const click = it.click;
        model.actions.set(id, () => (click as unknown as () => void)());
      }
      out.push(row);
    }
    while (out.length && out[out.length - 1].separator) out.pop();
    model.levels.set(levelId, { title, items: out });
    if (parent !== null) model.parents.set(levelId, parent);
  };
  build(template, '', '', null);
  return model;
}
