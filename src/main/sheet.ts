// Folhas por cima da página: a janela da chave (Bitwarden) e o monitor de memória.
// Como os menus de src/main/popover.ts, são views próprias (a página do site é nativa e cobre o HTML
// da UI). A página da folha só desenha o modelo e devolve a `key` do que foi clicado; cada key é
// trocada aqui pela ação guardada ao mostrar o modelo (a página nunca escolhe comandos).
import path from 'node:path';
import { WebContentsView, type BrowserWindow, type IpcMainEvent } from 'electron';
import type { SheetModel } from '../shared/types';
import { themeWebContents } from './theme-css';
import { trackFloatingView } from './drag-holes';

export const SHEET_URL = 'apollo://sheet/index.html';

export interface SheetPlace {
  x: number;
  y: number;
  width: number;
  /** 'top': começa em y e cresce para baixo; 'bottom': termina em y (cresce para cima). */
  align: 'top' | 'bottom';
  /** Altura máxima (a folha rola por dentro se o conteúdo passar disso). */
  maxHeight: number;
}

/** Retângulo da folha dentro da janela, com a altura que o conteúdo pediu. */
export function sheetBounds(at: SheetPlace, contentHeight: number, win: { width: number; height: number }):
  { x: number; y: number; width: number; height: number } {
  const width = Math.min(at.width, win.width);
  const height = Math.max(40, Math.min(Math.ceil(contentHeight), at.maxHeight, win.height));
  let y = at.align === 'top' ? at.y : at.y - height;
  const x = Math.max(0, Math.min(Math.round(at.x), win.width - width));
  y = Math.max(0, Math.min(Math.round(y), win.height - height));
  return { x, y, width, height };
}

export class Sheet {
  private view: WebContentsView | null = null;
  private ready: Promise<void> | null = null;
  private actions = new Map<string, () => void>();
  private place: SheetPlace | null = null;
  private height = 0;
  private sentJson = '';
  private shown = false;
  private suppressed = false;
  /** Até quando a perda de foco vem da própria ação (ver `pick`). */
  private keepUntil = 0;
  /** Pegar o teclado assim que aparecer (antes de medir, a view está invisível e não recebe foco). */
  private wantFocus = false;
  /** O que está sendo mostrado (os testes leem o modelo e clicam pelo `pick`). */
  model: SheetModel | null = null;

  /**
   * @param name vai na URL (`?vault`, `?memory`), para cada folha ser um alvo separado nos testes.
   * @param closeOnBlur fecha ao clicar fora (a janela da chave); o monitor de memória fica aberto.
   */
  constructor(private readonly win: BrowserWindow, private readonly name: string, private readonly closeOnBlur: boolean,
    private readonly onClose: () => void) {}

  isSender(event: IpcMainEvent): boolean {
    return Boolean(this.view) && event.sender === this.view!.webContents && event.senderFrame === this.view!.webContents.mainFrame
      && (event.senderFrame?.url ?? '').startsWith(`${SHEET_URL}?${this.name}`);
  }

  private ensure(): WebContentsView {
    if (this.view && !this.view.webContents.isDestroyed()) return this.view;
    const view = new WebContentsView({
      webPreferences: { preload: path.join(__dirname, 'sheet-preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    view.setBackgroundColor('#00000000');
    view.setVisible(false);
    trackFloatingView(view);
    const wc = view.webContents;
    themeWebContents(wc);
    wc.on('will-navigate', (e) => e.preventDefault());
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    if (this.closeOnBlur) wc.on('blur', () => this.blurred(view));
    this.ready = wc.loadURL(`${SHEET_URL}?${this.name}`).catch(() => {});
    this.view = view;
    return view;
  }

  get isOpen(): boolean {
    return this.shown;
  }

  /** Onde está na janela (null = fechada ou ainda medindo). */
  get bounds(): Electron.Rectangle | null {
    return this.shown && this.view && this.view.getVisible() ? this.view.getBounds() : null;
  }

  /**
   * Mostra (ou atualiza) a folha. `actions` liga cada key do modelo ao que fazer.
   * `focus`: pega o teclado (a janela da chave, para Esc e a busca); o monitor não rouba o foco.
   */
  show(model: SheetModel, actions: Map<string, () => void>, at: SheetPlace, focus: boolean): void {
    if (this.win.isDestroyed()) return;
    const view = this.ensure();
    const first = !this.shown;
    this.shown = true;
    if (first) this.wantFocus = focus;
    this.model = model;
    this.actions = actions;
    this.place = at;
    this.win.contentView.addChildView(view); // para o topo
    this.applyBounds();
    const json = JSON.stringify(model);
    void this.ready?.then(() => {
      if (view.webContents.isDestroyed() || !this.shown) return;
      if (json !== this.sentJson || first) {
        this.sentJson = json;
        view.webContents.send('sheet:model', model);
      }
      if (first && this.height > 0 && !this.suppressed) view.setVisible(true);
      this.focusIfVisible();
    });
  }

  /** A página mediu o conteúdo: ajusta a altura (e só então aparece, sem piscar no tamanho errado). */
  setContentHeight(height: number): void {
    this.height = height;
    if (!this.shown || !this.view) return;
    this.applyBounds();
    this.view.setVisible(!this.suppressed);
    this.focusIfVisible();
  }

  /**
   * Regressão: o foco ia para a folha antes de ela aparecer (ainda medindo a altura); invisível, ela
   * não recebia o foco, nunca o perdia, e não fechava mais ao clicar fora.
   */
  private focusIfVisible(): void {
    if (!this.wantFocus || !this.view || this.view.webContents.isDestroyed() || !this.view.getVisible()) return;
    this.wantFocus = false;
    this.view.webContents.focus();
  }

  /**
   * Clique (botão do mouse apertado) em qualquer outro lugar: na interface, na página, num painel.
   * Fecha a folha que fecha ao clicar fora, sem depender do foco (que às vezes nem chegou nela, e que
   * logo depois de uma ação ela pega de volta). Devolve true se fechou.
   */
  closeOnOutsideClick(target: Electron.WebContents): boolean {
    if (!this.closeOnBlur || !this.shown || (this.view && target === this.view.webContents)) return false;
    this.hide();
    return true;
  }

  /** Reposiciona (a janela mudou de tamanho) e volta para o topo (uma aba nova entrou por cima). */
  relayout(at?: SheetPlace): void {
    if (!this.shown || !this.view) return;
    if (at) this.place = at;
    this.win.contentView.addChildView(this.view);
    this.applyBounds();
  }

  private applyBounds(): void {
    if (!this.view || !this.place) return;
    const [width, height] = this.win.getContentSize();
    this.view.setBounds(sheetBounds(this.place, this.height || this.place.maxHeight, { width, height }));
  }

  /** Escondida por um diálogo (a página fica escondida também); volta com `relayout`. */
  setHidden(hidden: boolean): void {
    this.suppressed = hidden;
    if (!this.shown || !this.view || this.view.webContents.isDestroyed()) return;
    this.view.setVisible(!hidden && this.height > 0);
  }

  pick(key: string): void {
    const fn = this.actions.get(key);
    if (!fn) return;
    this.keepUntil = Date.now() + 1000;
    fn();
  }

  /**
   * Regressão: virar uma proteção recarrega a página, o recarregar puxa o foco para ela e a folha
   * (que fecha ao perder o foco) sumia no meio do ajuste. A primeira perda de foco logo depois de uma
   * ação da própria folha devolve o foco a ela; clicar fora depois disso fecha como sempre.
   */
  private blurred(view: WebContentsView): void {
    if (this.shown && Date.now() < this.keepUntil) {
      this.keepUntil = 0;
      if (!view.webContents.isDestroyed()) view.webContents.focus();
      return;
    }
    this.hide();
  }

  hide(): void {
    if (!this.shown) return;
    this.shown = false;
    this.wantFocus = false;
    this.model = null;
    this.actions = new Map();
    this.height = 0;
    this.sentJson = '';
    if (this.view && !this.view.webContents.isDestroyed()) {
      this.view.setVisible(false);
      this.view.webContents.send('sheet:model', null);
    }
    this.onClose();
  }
}
