// A vista do painel de IA: uma página interna (apollo://ai) no espaço dos painéis laterais.
// Sem privilégios: fala com o processo principal só pelo canal 'ai:command', validado aqui.
import { WebContentsView, type BrowserWindow, type IpcMainEvent } from 'electron';
import path from 'node:path';
import type { AiViewState } from '../../shared/ai';

export const AI_URL = 'apollo://ai/index.html';

export class AiPanelView {
  private view: WebContentsView | null = null;
  private ready: Promise<void> = Promise.resolve();
  private shown = false;

  constructor(private readonly win: BrowserWindow, private readonly state: () => AiViewState,
    /** Atalho do navegador digitado no painel (true = tratado, não chega à página). */
    private readonly onKey: (input: Electron.Input) => boolean = () => false) {}

  /** A mensagem veio mesmo da página do painel? */
  isSender(event: IpcMainEvent): boolean {
    const wc = this.view?.webContents;
    return Boolean(wc) && !wc!.isDestroyed() && event.sender === wc && event.senderFrame === wc!.mainFrame
      && (event.senderFrame?.url ?? '').startsWith(AI_URL.replace('index.html', ''));
  }

  get webContents(): Electron.WebContents | null {
    return this.view && !this.view.webContents.isDestroyed() ? this.view.webContents : null;
  }

  private ensure(): WebContentsView {
    if (this.view && !this.view.webContents.isDestroyed()) return this.view;
    const view = new WebContentsView({
      webPreferences: {
        preload: path.join(__dirname, 'ai-preload.js'),
        sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: true,
      },
    });
    view.setBackgroundColor('#1f1f25');
    const wc = view.webContents;
    wc.on('will-navigate', (e) => e.preventDefault());
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    wc.on('before-input-event', (e, input) => { if (this.onKey(input)) e.preventDefault(); });
    wc.on('render-process-gone', () => { this.view = null; this.shown = false; });
    // Regressão: o primeiro estado era descartado ("carregando") e o painel abria vazio.
    wc.on('did-finish-load', () => this.sendState());
    this.ready = wc.loadURL(AI_URL).catch(() => {});
    this.view = view;
    return view;
  }

  show(bounds: Electron.Rectangle, visible: boolean, radius = 0): void {
    if (this.win.isDestroyed()) return;
    const view = this.ensure();
    if (!this.shown) { this.win.contentView.addChildView(view); this.shown = true; }
    view.setBounds(bounds);
    view.setBorderRadius(radius);
    view.setVisible(visible && bounds.width > 0);
  }

  hide(): void {
    if (!this.view || !this.shown) return;
    this.view.setVisible(false);
    if (!this.win.isDestroyed()) this.win.contentView.removeChildView(this.view);
    this.shown = false;
  }

  /** Foca a caixa de mensagem (ao abrir o painel ou anexar algo). */
  focus(): void {
    const wc = this.webContents;
    if (!wc) return;
    void this.ready.then(() => { if (!wc.isDestroyed()) { wc.focus(); wc.send('ai:focus'); } });
  }

  sendState(): void {
    const wc = this.webContents;
    if (!wc || !wc.getURL().startsWith(AI_URL.replace('index.html', ''))) return;
    wc.send('ai:state', this.state());
  }

  destroy(): void {
    this.hide();
    if (this.view && !this.view.webContents.isDestroyed()) this.view.webContents.close();
    this.view = null;
  }
}
