// Janelas dos sites instalados como aplicativo: só a página, na sessão do workspace, com o
// bloqueador e o preenchimento do Apollo (mesmo preload das abas). Link para outro site sai da
// janela e abre como aba no Apollo; popups de login continuam como janela na mesma sessão.
import { BrowserWindow, type Session } from 'electron';
import { siteOf } from './privacy/rules';
import type { WebApp } from './web-apps';

export interface AppWindowHooks {
  session(workspaceId: string): Session;
  preload: string;
  /** Abre um endereço como aba do Apollo (no workspace do aplicativo). */
  openInBrowser(workspaceId: string, url: string): void;
  /** A última janela de aplicativo fechou. */
  onAllClosed(): void;
}

export class AppWindows {
  private readonly open = new Map<string, BrowserWindow>();

  constructor(private readonly hooks: AppWindowHooks) {}

  get count(): number { return this.open.size; }
  windowOf(id: string): BrowserWindow | null { return this.open.get(id) ?? null; }

  /** Abre (ou traz para frente) a janela do aplicativo. */
  show(a: WebApp): BrowserWindow {
    const existing = this.open.get(a.id);
    if (existing && !existing.isDestroyed()) {
      if (existing.isMinimized()) existing.restore();
      existing.focus();
      return existing;
    }
    const win = new BrowserWindow({
      width: 1100, height: 800, minWidth: 360, minHeight: 300,
      title: a.name,
      ...(a.icon ? { icon: a.icon } : {}),
      autoHideMenuBar: true,
      backgroundColor: '#ffffff',
      webPreferences: { session: this.hooks.session(a.workspaceId), sandbox: true, contextIsolation: true, nodeIntegration: false, preload: this.hooks.preload, spellcheck: true },
    });
    this.open.set(a.id, win);
    const wc = win.webContents;
    const site = siteOf(a.url);
    const inScope = (url: string) => !/^https?:/i.test(url) || siteOf(url) === site;
    wc.on('will-navigate', (e) => {
      if (inScope(e.url)) return;
      e.preventDefault();
      this.hooks.openInBrowser(a.workspaceId, e.url);
    });
    wc.setWindowOpenHandler(({ url, disposition }) => {
      if (disposition === 'foreground-tab' || disposition === 'background-tab' || (disposition === 'new-window' && !inScope(url))) {
        if (/^https?:/i.test(url)) this.hooks.openInBrowser(a.workspaceId, url);
        return { action: 'deny' };
      }
      // Popup de login (OAuth/SSO): janela na mesma sessão.
      return { action: 'allow', overrideBrowserWindowOptions: { width: 520, height: 720, autoHideMenuBar: true,
        webPreferences: { session: this.hooks.session(a.workspaceId), sandbox: true, contextIsolation: true, nodeIntegration: false } } };
    });
    // Título da janela: o da página, com o nome do aplicativo quando ela não diz.
    wc.on('page-title-updated', (e, title) => { e.preventDefault(); win.setTitle(title && !title.includes(a.name) ? `${title} — ${a.name}` : title || a.name); });
    win.on('closed', () => {
      this.open.delete(a.id);
      if (!this.open.size) this.hooks.onAllClosed();
    });
    void win.loadURL(a.url).catch(() => {});
    return win;
  }

  close(id: string): void {
    const w = this.open.get(id);
    if (w && !w.isDestroyed()) w.close();
  }
}
