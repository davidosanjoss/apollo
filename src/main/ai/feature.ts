// Painel de IA + captura de página, ligados ao navegador por uma interface pequena (AiHost).
import { ClipboardItem, clipboard, dialog, net, shell, type BrowserWindow, type NativeImage, type WebContents } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { validAiPageCommand, type AiPageCommand, type AiProvider } from '../../shared/ai';
import type { CaptureInfo, CaptureRect, SettingsInfo, UiCommand, UiEvent } from '../../shared/types';
import { captureFileName, captureFullPage, captureVisible, clampRect, imageForAi, thumbnail } from '../capture';
import { uniqueName } from '../download-names';
import type { Cipher } from '../session-cookies';
import { AiPanelView } from './panel';
import { AiService, pageTextForAi, type AiStorage } from './service';
import { shorten } from '../context-menu';

/** Mundo isolado para ler o texto da página (não vê nem altera os scripts dela). */
const TEXT_WORLD = 1004;

export interface AiHost {
  win: BrowserWindow;
  /** Página da web da aba ativa (null: aba vazia, página interna ou hibernada). */
  activePage(): { wc: WebContents; title: string; url: string } | null;
  openTab(url: string): void;
  /** Fecha o painel lateral comum (só um painel aberto por vez). */
  closeSidePanel(): void;
  panelBounds(): Electron.Rectangle;
  overlayOpen(): boolean;
  /** Atalho do navegador digitado no painel (true = tratado). */
  onKey(input: Electron.Input): boolean;
  /** Mostra a página da aba ativa enquanto `fn` roda (captura com um diálogo aberto por cima). */
  withPageVisible<T>(fn: () => Promise<T>): Promise<T>;
  push(): void;
  sendUi(ev: UiEvent): void;
  downloadsDir(): string;
}

export class AiFeature {
  readonly service: AiService;
  readonly panel: AiPanelView;
  private open = false;
  private capture: (CaptureInfo & { image: NativeImage | null; forAi: boolean; url: string }) | null = null;
  private lastProviders = '';

  constructor(private readonly host: AiHost, storage: AiStorage, cipher: Cipher | null, private readonly kv: AiStorage) {
    this.service = new AiService({
      storage, cipher,
      provider: (p: AiProvider) => ({
        fetch: ((url: string | URL | Request, init?: RequestInit) => net.fetch(url as string, init)) as typeof fetch,
        baseUrl: process.env[`APOLLO_AI_BASE_${p.toUpperCase()}`] || undefined,
      }),
      onChange: () => {
        this.panel.sendState();
        const sig = JSON.stringify(this.service.providers());
        if (sig !== this.lastProviders) { this.lastProviders = sig; this.host.push(); }
      },
    });
    this.panel = new AiPanelView(host.win, () => this.service.viewState(Boolean(this.host.activePage())), (i) => this.host.onKey(i));
  }

  get isOpen(): boolean { return this.open; }

  width(): number {
    const w = Number(this.kv.getKv('ai.width'));
    return Number.isFinite(w) && w >= 260 ? w : 420;
  }

  setWidth(w: number): void {
    this.kv.setKv('ai.width', String(Math.round(w)));
    this.host.push();
  }

  openPanel(): void {
    if (!this.open) {
      this.host.closeSidePanel();
      this.open = true;
      void this.service.load();
    }
    this.layout();
    this.panel.focus();
    this.host.push();
  }

  close(): void {
    if (!this.open) return;
    this.open = false;
    this.panel.hide();
    this.host.push();
  }

  toggle(): void {
    if (this.open) this.close();
    else this.openPanel();
  }

  layout(): void {
    if (!this.open) return;
    this.panel.show(this.host.panelBounds(), !this.host.overlayOpen());
  }

  /** A aba ativa mudou (botões de anexar dependem de haver uma página). */
  activeChanged(): void {
    if (this.open) this.panel.sendState();
  }

  settingsInfo(keyring: boolean): SettingsInfo['ai'] {
    return { providers: this.service.providers(), keyring };
  }

  uiState(): { ai: { open: boolean; width: number }; capture: CaptureInfo | null } {
    const c = this.capture;
    return {
      ai: { open: this.open, width: this.width() },
      capture: c ? { mode: c.mode, width: c.width, height: c.height, busy: c.busy, notice: c.notice, savedPath: c.savedPath } : null,
    };
  }

  // ------------------------------------------------------------ página do painel

  handlePageCommand(raw: unknown): void {
    if (!validAiPageCommand(raw)) return;
    const cmd: AiPageCommand = raw;
    switch (cmd.type) {
      case 'send': void this.service.send(cmd.text); break;
      case 'stop': this.service.stop(); break;
      case 'new-chat': this.service.newChat(); break;
      case 'model': this.service.setModel(cmd.model); break;
      case 'attach-page': void this.attachPage(); break;
      case 'capture': void this.startCapture(true); break;
      case 'remove-attachment': this.service.removeAttachment(cmd.index); break;
      case 'settings': this.host.sendUi({ type: 'open-settings', section: 'ai' }); break;
      case 'open-link': this.host.openTab(cmd.url); break;
      case 'copy': void clipboard.writeText(cmd.text); break;
    }
  }

  /** Anexa o texto da página da aba ativa (e abre o painel). */
  async attachPage(): Promise<void> {
    const page = this.host.activePage();
    if (!page) return;
    let text = '';
    try {
      text = String(await page.wc.executeJavaScriptInIsolatedWorld(TEXT_WORLD, [{ code: '(document.body && document.body.innerText) || ""' }]) ?? '');
    } catch { /* página sem script (ex.: PDF): vai só título e endereço */ }
    this.service.attach({ kind: 'page', title: page.title, url: page.url, text: pageTextForAi(text) },
      { kind: 'page', label: page.title || page.url });
    this.openPanel();
  }

  attachSelection(text: string, url: string): void {
    const t = text.trim().slice(0, 20_000);
    if (!t) return;
    this.service.attach({ kind: 'selection', url, text: t }, { kind: 'selection', label: `“${shorten(t)}”` });
    this.openPanel();
  }

  // ------------------------------------------------------------ captura

  async startCapture(forAi = false): Promise<void> {
    const page = this.host.activePage();
    if (!page || this.capture?.busy) return;
    this.capture = { mode: 'visible', width: 0, height: 0, busy: true, notice: null, savedPath: null, image: null, forAi, url: page.url };
    this.host.push();
    await this.shoot('visible');
  }

  private async shoot(mode: 'visible' | 'full'): Promise<void> {
    const c = this.capture;
    const page = this.host.activePage();
    if (!c) return;
    c.busy = true;
    c.mode = mode;
    c.notice = null;
    c.savedPath = null;
    this.host.push();
    try {
      if (!page) throw new Error('sem página');
      let cut = false;
      const image = await this.host.withPageVisible(async () => {
        if (mode === 'visible') return captureVisible(page.wc);
        try {
          const r = await captureFullPage(page.wc);
          cut = r.cut;
          return r.image;
        } catch {
          c.notice = 'Não deu para capturar a página inteira (as ferramentas do desenvolvedor estão abertas?). Ficou a área visível.';
          c.mode = 'visible';
          return captureVisible(page.wc);
        }
      });
      if (this.capture !== c) return; // fechada enquanto capturava
      if (image.isEmpty()) throw new Error('vazia');
      c.image = image;
      const s = image.getSize();
      c.width = s.width;
      c.height = s.height;
      if (cut) c.notice = 'A página é muito longa: a captura parou em 16.000 pixels.';
      this.host.sendUi({ type: 'capture-image', dataUrl: image.toDataURL() });
    } catch {
      if (this.capture === c) c.notice = 'Não deu para capturar esta página.';
    } finally {
      if (this.capture === c) { c.busy = false; this.host.push(); }
    }
  }

  private cropped(rect: CaptureRect | null): NativeImage | null {
    const c = this.capture;
    if (!c?.image) return null;
    if (!rect) return c.image;
    const r = clampRect(rect, c.image.getSize());
    return r ? c.image.crop(r) : null;
  }

  async handleUiCommand(cmd: UiCommand): Promise<boolean> {
    switch (cmd.type) {
      case 'ai:toggle': this.toggle(); return true;
      case 'ai:attach-page': await this.attachPage(); return true;
      case 'ai:width': this.setWidth(cmd.width); return true;
      case 'ai:set-key': await this.service.setKey(cmd.provider, cmd.key); return true;
      case 'capture:start': await this.startCapture(cmd.forAi); return true;
      case 'capture:mode': if (this.capture && !this.capture.busy) await this.shoot(cmd.mode); return true;
      case 'capture:close': this.capture = null; this.host.push(); return true;
      case 'capture:show-file': if (this.capture?.savedPath) shell.showItemInFolder(this.capture.savedPath); return true;
      case 'capture:copy': {
        const img = this.cropped(cmd.rect);
        if (!img || !this.capture) return true;
        await clipboard.write([new ClipboardItem({ 'image/png': new Blob([new Uint8Array(img.toPNG())], { type: 'image/png' }) })]);
        this.capture.notice = 'Copiada para a área de transferência.';
        this.host.push();
        return true;
      }
      case 'capture:save': await this.save(cmd.rect); return true;
      case 'capture:ai': {
        const img = this.cropped(cmd.rect);
        const c = this.capture;
        if (!img || !c) return true;
        const { mime, base64 } = imageForAi(img);
        const s = img.getSize();
        let host = c.url;
        try { host = new URL(c.url).hostname; } catch { /* endereço estranho: mostra como veio */ }
        this.service.attach({ kind: 'image', label: `Captura de ${host}`, mime, base64 },
          { kind: 'image', label: `Captura de ${host} (${s.width}×${s.height})`, thumb: thumbnail(img) });
        this.capture = null;
        this.openPanel();
        return true;
      }
      default: return false;
    }
  }

  private async save(rect: CaptureRect | null): Promise<void> {
    const img = this.cropped(rect);
    const c = this.capture;
    if (!img || !c) return;
    const dir = this.host.downloadsDir();
    let file: string | undefined;
    if (process.env.APOLLO_TEST_HOOKS) {
      file = path.join(dir, uniqueName(captureFileName(), (n) => fs.existsSync(path.join(dir, n))));
    } else {
      const r = await dialog.showSaveDialog(this.host.win, {
        defaultPath: path.join(dir, captureFileName()),
        filters: [{ name: 'Imagem PNG', extensions: ['png'] }],
      });
      file = r.canceled ? undefined : r.filePath;
    }
    if (!file || this.capture !== c) return;
    try {
      await fs.promises.writeFile(file, img.toPNG());
      c.savedPath = file;
      c.notice = `Salva em ${path.basename(file)}.`;
    } catch (err) {
      c.notice = `Não deu para salvar: ${(err as Error).message}`;
    }
    this.host.push();
  }

  destroy(): void {
    this.service.stop();
    this.panel.destroy();
  }
}
