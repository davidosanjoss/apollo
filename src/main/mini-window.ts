// Mini janela (como a do Firefox 160): a página de uma aba vai para uma janelinha sempre por
// cima das outras — placar, chat, cronômetro, aula. É a MESMA página (nada recarrega: vídeo,
// conversa e rolagem continuam); fechar a mini janela, ou clicar na aba, devolve a página.
// No KDE (Wayland) quem mantém por cima é o script do KWin (kde-pip.ts), pelo título.
import { BrowserWindow, screen, type WebContentsView } from 'electron';
import { MINI_SUFFIX } from './kde-pip';

export interface MiniHooks {
  /** A mini janela fechou: a página volta para a aba. */
  onClosed(tabId: string): void;
  /** Uma mini janela abriu (KWin: carregar o script que a mantém por cima). */
  onOpened(): void;
}

export class MiniWindows {
  private readonly open = new Map<string, { win: BrowserWindow; view: WebContentsView }>();

  constructor(private readonly hooks: MiniHooks) {}

  has(tabId: string): boolean { return this.open.has(tabId); }
  get tabIds(): string[] { return [...this.open.keys()]; }
  windowOf(tabId: string): BrowserWindow | null { return this.open.get(tabId)?.win ?? null; }

  /** Leva a página da aba para uma mini janela no canto inferior direito da tela. */
  show(tabId: string, view: WebContentsView, title: string): void {
    const existing = this.open.get(tabId);
    if (existing) { existing.win.focus(); return; }
    const area = screen.getPrimaryDisplay().workArea;
    const width = 480;
    const height = 320;
    const win = new BrowserWindow({
      width, height, minWidth: 200, minHeight: 120,
      x: area.x + area.width - width - 24, y: area.y + area.height - height - 24,
      title: `${title || 'Página'} ${MINI_SUFFIX}`,
      alwaysOnTop: true,
      autoHideMenuBar: true,
      backgroundColor: '#ffffff',
      // Sem página própria: só abriga a da aba.
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    win.setAlwaysOnTop(true, 'floating');
    const fit = () => {
      const [w, h] = win.getContentSize();
      view.setBounds({ x: 0, y: 0, width: w, height: h });
    };
    win.contentView.addChildView(view);
    view.setVisible(true);
    fit();
    win.on('resize', fit);
    const wc = view.webContents;
    const retitle = () => { if (!win.isDestroyed()) win.setTitle(`${wc.getTitle() || 'Página'} ${MINI_SUFFIX}`); };
    wc.on('page-title-updated', retitle);
    this.open.set(tabId, { win, view });
    // Fechou pelo X da mini janela: a página sai ANTES de a janela ser destruída (senão ia junto).
    win.on('close', () => {
      wc.removeListener('page-title-updated', retitle);
      if (this.open.get(tabId)?.win !== win) return; // release() já cuidou
      this.open.delete(tabId);
      win.contentView.removeChildView(view);
      if (!this.closingAll) this.hooks.onClosed(tabId);
    });
    this.hooks.onOpened();
  }

  /** Tira a página da mini janela (antes de devolvê-la à janela principal) e fecha. */
  release(tabId: string): WebContentsView | null {
    const m = this.open.get(tabId);
    if (!m) return null;
    this.open.delete(tabId);
    if (!m.win.isDestroyed()) {
      m.win.contentView.removeChildView(m.view);
      m.win.close();
    }
    return m.view;
  }

  private closingAll = false;

  /**
   * A janela do navegador vai fechar: as mini janelas também. Cada página volta (escondida)
   * para `home`, que a destrói ao fechar junto com as outras abas.
   */
  closeAll(home: BrowserWindow): void {
    this.closingAll = true;
    for (const [id, { win, view }] of [...this.open]) {
      this.open.delete(id);
      if (!win.isDestroyed()) {
        win.contentView.removeChildView(view);
        win.close();
      }
      view.setVisible(false);
      if (!home.isDestroyed()) home.contentView.addChildView(view, 0);
    }
  }
}
