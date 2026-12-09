// Prévia de link (como no Firefox e no Arc): o link abre numa janela por cima da página, sem
// virar aba. A interface desenha a moldura (com a página de trás desfocada) e diz onde fica o
// miolo; aqui fica a página da prévia, na sessão do workspace (com os logins dele).
// "Abrir em aba" leva o endereço atual da prévia para uma aba nova; Esc ou × fecham.
import { WebContentsView, type BrowserWindow, type Session, type WebContents } from 'electron';
import type { PreviewInfo } from '../shared/types';

export interface PreviewHooks {
  session(workspaceId: string): Session;
  preload: string;
  /** Mudou título/endereço/carregamento (null = fechou). */
  onChange(info: PreviewInfo | null): void;
  /** Link "nova aba" dentro da prévia. */
  openTab(workspaceId: string, url: string): void;
}

export class LinkPreview {
  private view: WebContentsView | null = null;
  private workspaceId: string | null = null;
  private info: PreviewInfo | null = null;

  constructor(private readonly win: BrowserWindow, private readonly hooks: PreviewHooks) {}

  get current(): PreviewInfo | null { return this.info; }
  get workspace(): string | null { return this.workspaceId; }
  webContents(): WebContents | null { return this.view && !this.view.webContents.isDestroyed() ? this.view.webContents : null; }

  open(url: string, workspaceId: string): void {
    if (!/^https?:/i.test(url)) return;
    this.close();
    const view = new WebContentsView({
      webPreferences: { session: this.hooks.session(workspaceId), sandbox: true, contextIsolation: true, nodeIntegration: false, preload: this.hooks.preload },
    });
    view.setBackgroundColor('#ffffff');
    view.setVisible(false); // aparece quando a interface disser onde (setBounds)
    this.win.contentView.addChildView(view);
    this.view = view;
    this.workspaceId = workspaceId;
    const wc = view.webContents;
    const update = () => {
      if (wc.isDestroyed() || this.view !== view) return;
      this.info = { url: wc.getURL() || url, title: wc.getTitle(), loading: wc.isLoading() };
      this.hooks.onChange(this.info);
    };
    for (const ev of ['did-start-loading', 'did-stop-loading', 'page-title-updated', 'did-navigate', 'did-navigate-in-page'] as const) wc.on(ev as 'did-stop-loading', update);
    wc.on('before-input-event', (e, input) => {
      if (input.type === 'keyDown' && input.key === 'Escape' && !input.control && !input.alt && !input.meta) { e.preventDefault(); this.close(); }
    });
    wc.setWindowOpenHandler(({ url: u }) => {
      if (/^https?:/i.test(u)) this.hooks.openTab(workspaceId, u);
      return { action: 'deny' };
    });
    this.info = { url, title: '', loading: true };
    this.hooks.onChange(this.info);
    wc.loadURL(url).catch(() => {});
  }

  /** Onde fica o miolo da moldura (coordenadas da janela). */
  setBounds(r: { x: number; y: number; width: number; height: number }): void {
    if (!this.view || r.width < 2 || r.height < 2) return;
    this.view.setBounds(r);
    // Por cima de tudo (outra camada pode ter entrado depois).
    this.win.contentView.addChildView(this.view);
    if (!this.view.getVisible()) {
      this.view.setVisible(true);
      this.view.webContents.focus();
    }
  }

  close(): void {
    const view = this.view;
    if (!view) return;
    this.view = null;
    this.workspaceId = null;
    this.info = null;
    this.win.contentView.removeChildView(view);
    if (!view.webContents.isDestroyed()) view.webContents.close();
    this.hooks.onChange(null);
  }
}
