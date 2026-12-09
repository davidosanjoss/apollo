// Menus da interface que abrem por cima da página (pastas de favoritos, "⋯" das funcionalidades).
// A página do site é nativa e fica POR CIMA do HTML da UI, então o menu não pode ser HTML da UI:
// é uma view própria, no topo de tudo (como a lista de sugestões da barra de endereço).
// Só desenha e avisa o clique; quem decide o que fazer é a UI. Fecha ao perder o foco ou com Esc.
import path from 'node:path';
import { WebContentsView, type BrowserWindow, type IpcMainEvent } from 'electron';
import type { PopoverItem } from '../shared/types';
import { themeWebContents } from './theme-css';
import { trackFloatingView } from './drag-holes';

export const POPOVER_URL = 'apollo://popover/index.html';
/** Medidas iguais ao CSS de src/pages/popover. */
export const POPOVER_ROW = 36;
export const POPOVER_PAD = 8;
export const POPOVER_TITLE = 34;
export const POPOVER_WIDTH = 320;
/** Menus de contexto (botão direito): linhas mais baixas e uma divisória fina. */
export const POPOVER_ROW_DENSE = 30;
export const POPOVER_SEP = 9;
export const POPOVER_WIDTH_DENSE = 320;

/** Altura do menu: `rows` é a quantidade de linhas comuns, ou as linhas (com divisórias). */
export function popoverHeight(rows: number | PopoverItem[], titled: boolean, dense = false): number {
  const row = dense ? POPOVER_ROW_DENSE : POPOVER_ROW;
  const body = typeof rows === 'number' ? rows * row : rows.reduce((h, it) => h + (it.separator ? POPOVER_SEP : row), 0);
  return body + POPOVER_PAD * 2 + (titled ? POPOVER_TITLE : 0) + 2;
}

/**
 * Menu de contexto no ponto (x, y), como o nativo: abre para a direita e para baixo; sem
 * espaço, vira para o outro lado; maior que a janela, encolhe (e a lista rola).
 */
export function contextMenuBounds(p: { x: number; y: number }, items: PopoverItem[], titled: boolean,
  win: { width: number; height: number }): { x: number; y: number; width: number; height: number } {
  const width = Math.min(POPOVER_WIDTH_DENSE, win.width);
  const height = Math.min(popoverHeight(items, titled, true), win.height);
  const x = p.x + width <= win.width ? p.x : p.x - width;
  const y = p.y + height <= win.height ? p.y : p.y - height;
  return {
    x: Math.max(0, Math.min(Math.round(x), win.width - width)),
    y: Math.max(0, Math.min(Math.round(y), win.height - height)),
    width, height,
  };
}

/**
 * Onde o menu fica: encostado no ponto pedido, sem sair da janela.
 * `side`: 'right' abre para a direita de x; 'left' termina em x (abre para a esquerda).
 * `align`: 'top' começa em y; 'bottom' termina em y.
 */
export function popoverBounds(at: { x: number; y: number; side: 'left' | 'right'; align: 'top' | 'bottom' }, count: number | PopoverItem[], titled: boolean,
  win: { width: number; height: number }): { x: number; y: number; width: number; height: number } {
  const width = Math.min(POPOVER_WIDTH, win.width);
  const height = Math.min(popoverHeight(count, titled), win.height);
  let x = at.side === 'right' ? at.x : at.x - width;
  let y = at.align === 'top' ? at.y : at.y - height;
  x = Math.max(0, Math.min(Math.round(x), win.width - width));
  y = Math.max(0, Math.min(Math.round(y), win.height - height));
  return { x, y, width, height };
}

export class Popover {
  private view: WebContentsView | null = null;
  private ready: Promise<void> | null = null;
  private menuId: string | null = null;
  /** O que está sendo mostrado (testes conferem as linhas e escolhem uma pelo `pickPopover`). */
  lastShown: { menuId: string; title: string; items: PopoverItem[] } | null = null;

  constructor(private readonly win: BrowserWindow, private readonly onClose: (menuId: string) => void) {}

  /** O clique veio mesmo do menu (e não de uma página)? */
  isSender(event: IpcMainEvent): boolean {
    return Boolean(this.view) && event.sender === this.view!.webContents && event.senderFrame === this.view!.webContents.mainFrame
      && (event.senderFrame?.url ?? '').startsWith(POPOVER_URL);
  }

  private ensure(): WebContentsView {
    if (this.view && !this.view.webContents.isDestroyed()) return this.view;
    const view = new WebContentsView({
      webPreferences: { preload: path.join(__dirname, 'popover-preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    view.setBackgroundColor('#00000000');
    view.setVisible(false);
    trackFloatingView(view);
    const wc = view.webContents;
    themeWebContents(wc);
    wc.on('will-navigate', (e) => e.preventDefault());
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    // Clicou fora (na página, na interface ou em outra janela): fecha.
    wc.on('blur', () => this.hide());
    this.ready = wc.loadURL(POPOVER_URL).catch(() => {});
    this.view = view;
    return view;
  }

  /** `at` com side/align: menu da interface. Só {x, y}: menu de contexto naquele ponto (linhas mais baixas). */
  show(menuId: string, at: { x: number; y: number; side?: 'left' | 'right'; align?: 'top' | 'bottom' }, title: string, items: PopoverItem[]): void {
    if (this.win.isDestroyed()) return;
    const view = this.ensure();
    const [width, height] = this.win.getContentSize();
    const reopen = this.menuId === menuId;
    const dense = !at.side || !at.align;
    this.menuId = menuId;
    this.lastShown = { menuId, title, items };
    this.win.contentView.addChildView(view); // para o topo (acima da página e dos painéis)
    view.setBounds(dense ? contextMenuBounds(at, items, Boolean(title), { width, height })
      : popoverBounds({ x: at.x, y: at.y, side: at.side!, align: at.align! }, items, Boolean(title), { width, height }));
    void this.ready?.then(() => {
      if (view.webContents.isDestroyed() || this.menuId !== menuId) return;
      view.webContents.send('popover:items', { title, items, dense });
      view.setVisible(true);
      if (!reopen || !view.webContents.isFocused()) view.webContents.focus();
    });
  }

  hide(): void {
    const id = this.menuId;
    this.menuId = null;
    if (this.view && !this.view.webContents.isDestroyed()) this.view.setVisible(false);
    if (id) this.onClose(id);
  }

  get openMenu(): string | null {
    return this.menuId;
  }
}
