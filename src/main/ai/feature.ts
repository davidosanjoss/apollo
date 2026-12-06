// Painel de IA + captura de página, ligados ao navegador por uma interface pequena (AiHost).
import { ClipboardItem, clipboard, dialog, net, shell, type BrowserWindow, type NativeImage, type WebContents, type WebContentsView } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { validAiPageCommand, type AiPageCommand, type AiProvider } from '../../shared/ai';
import type { CaptureInfo, CaptureRect, SettingsInfo, UiCommand, UiEvent, UiState } from '../../shared/types';
import { captureFileName, captureFullPage, captureVisible, clampRect, imageForAi, thumbnail } from '../capture';
import { uniqueName } from '../download-names';
import type { Cipher } from '../session-cookies';
import { AiPanelView } from './panel';
import { AiService, pageTextForAi, type AiStorage } from './service';
import { shorten } from '../context-menu';
import { AI_ASSISTANT_NAMES, focusComposerScript, isAssistant, pageForSite, parseAssistants, readComposerScript, selectionForSite, siteInfo,
  type AiAssistant, type AiSite } from './sites';
import { AI_BAR_ROW, AI_CARD_PAD, AI_CARD_RADIUS } from '../../shared/types';

/** Mundo isolado para ler o texto da página (não vê nem altera os scripts dela). */
const TEXT_WORLD = 1004;
/** Mundo isolado para achar o campo de mensagem nos sites dos assistentes. */
const SITE_WORLD = 1005;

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
  activeWorkspaceId(): string;
  /** Vista para o site de um assistente, com os logins do workspace. */
  siteView(workspaceId: string): WebContentsView;
  sessionReady(workspaceId: string): Promise<void>;
  popup(items: Electron.MenuItemConstructorOptions[], x: number, y: number): void;
}

export class AiFeature {
  readonly service: AiService;
  readonly panel: AiPanelView;
  private open = false;
  private capture: (CaptureInfo & { image: NativeImage | null; forAi: boolean; url: string }) | null = null;
  private lastProviders = '';
  /** Sites dos assistentes abertos, por workspace|site (continuam vivos ao trocar). */
  private readonly sites = new Map<string, WebContentsView>();
  private shownSite: WebContentsView | null = null;
  /** Aviso na barra do painel (ex.: não achou o campo de mensagem). */
  private notice: string | null = null;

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

  /** Assistentes na barra do painel, na ordem escolhida. */
  assistants(): AiAssistant[] { return parseAssistants(this.kv.getKv('ai.assistants')); }

  assistant(): AiAssistant {
    const list = this.assistants();
    const a = this.kv.getKv('ai.assistant');
    return isAssistant(a) && list.includes(a) ? a : list[0];
  }

  private site(): AiSite | null {
    const a = this.assistant();
    return a === 'api' ? null : a;
  }

  setAssistants(list: AiAssistant[]): void {
    this.kv.setKv('ai.assistants', JSON.stringify(list));
    for (const [key, v] of this.sites) {
      if (!list.includes(key.split('|')[1] as AiAssistant)) this.dropSite(key, v);
    }
    this.layout();
    this.host.push();
  }

  selectAssistant(a: AiAssistant): void {
    if (!this.assistants().includes(a)) return;
    this.kv.setKv('ai.assistant', a);
    this.notice = null;
    if (!this.open) this.openPanel(); else { this.layout(); this.host.push(); }
  }

  /** Site do assistente no workspace ativo (criado na primeira vez). */
  private siteViewFor(site: AiSite): WebContentsView {
    const ws = this.host.activeWorkspaceId();
    const key = `${ws}|${site}`;
    const existing = this.sites.get(key);
    if (existing && !existing.webContents.isDestroyed()) return existing;
    const view = this.host.siteView(ws);
    const wc = view.webContents;
    wc.on('render-process-gone', () => { if (this.sites.get(key) === view) this.dropSite(key, view); });
    wc.on('did-stop-loading', () => this.host.push());
    this.sites.set(key, view);
    void this.host.sessionReady(ws).then(() => { if (!wc.isDestroyed()) wc.loadURL(siteInfo(site).url).catch(() => {}); });
    return view;
  }

  private dropSite(key: string, view: WebContentsView): void {
    this.sites.delete(key);
    if (this.shownSite === view) { this.host.win.contentView.removeChildView(view); this.shownSite = null; }
    if (!view.webContents.isDestroyed()) view.webContents.close();
  }

  /** Workspace excluído: os sites abertos com os logins dele fecham. */
  forgetWorkspace(workspaceId: string): void {
    for (const [key, v] of [...this.sites]) if (key.startsWith(`${workspaceId}|`)) this.dropSite(key, v);
    this.layout();
  }

  /** Sites carregados no workspace ativo (para a barra mostrar quais já estão abertos). */
  private loaded(): Set<AiAssistant> {
    const ws = this.host.activeWorkspaceId();
    return new Set([...this.sites.keys()].filter((k) => k.startsWith(`${ws}|`)).map((k) => k.split('|')[1] as AiAssistant));
  }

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
    this.hideSite();
    this.host.push();
  }

  private hideSite(): void {
    if (this.shownSite && !this.host.win.isDestroyed()) this.host.win.contentView.removeChildView(this.shownSite);
    this.shownSite = null;
  }

  toggle(): void {
    if (this.open) this.close();
    else this.openPanel();
  }

  layout(): void {
    if (!this.open) return;
    // A barra dos assistentes (desenhada pela UI) fica em cima; a página, embaixo dela.
    const b = this.host.panelBounds();
    const site = this.site();
    const bar = (site ? 2 : 1) * AI_BAR_ROW;
    // Dentro do cartão desenhado pela UI: margem + borda de 1px; os cantos da página acompanham o cartão.
    const inset = AI_CARD_PAD + 1;
    const bounds = { x: b.x + inset, y: b.y + inset + bar, width: Math.max(0, b.width - 2 * inset), height: Math.max(0, b.height - 2 * inset - bar) };
    const visible = !this.host.overlayOpen() && bounds.width > 0;
    if (!site) {
      this.hideSite();
      this.panel.show(bounds, visible, AI_CARD_RADIUS - 1);
      return;
    }
    this.panel.hide();
    const view = this.siteViewFor(site);
    if (this.shownSite !== view) {
      this.hideSite();
      this.host.win.contentView.addChildView(view);
      this.shownSite = view;
    }
    view.setBounds(bounds);
    view.setBorderRadius(AI_CARD_RADIUS - 1);
    view.setVisible(visible);
  }

  /** A aba ativa mudou (botões de anexar dependem de haver uma página). */
  activeChanged(): void {
    if (this.open) this.panel.sendState();
  }

  settingsInfo(keyring: boolean): SettingsInfo['ai'] {
    return { providers: this.service.providers(), keyring };
  }

  uiState(): { ai: UiState['ai']; capture: CaptureInfo | null } {
    const c = this.capture;
    const loaded = this.loaded();
    const site = this.site();
    const view = site ? this.sites.get(`${this.host.activeWorkspaceId()}|${site}`) : undefined;
    return {
      ai: { open: this.open, width: this.width(), assistant: this.assistant(), notice: this.notice,
        loading: Boolean(view && !view.webContents.isDestroyed() && view.webContents.isLoading()),
        assistants: this.assistants().map((id) => ({ id, name: AI_ASSISTANT_NAMES[id], loaded: id === 'api' || loaded.has(id) })) },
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

  // ------------------------------------------------------------ sites dos assistentes

  /**
   * Põe texto ou imagem no campo de mensagem do assistente ativo, como se a pessoa colasse
   * (Ctrl+V). Nunca envia. Sem achar o campo (site mudou, não está logado), fica na área de
   * transferência e o aviso diz para colar.
   */
  private async putInSite(content: { text: string } | { image: NativeImage }): Promise<void> {
    const site = this.site();
    if (!site) return;
    this.notice = null;
    this.openPanel();
    const view = this.siteViewFor(site);
    const wc = view.webContents;
    if (wc.isLoading() || !wc.getURL()) await new Promise<void>((r) => { const t = setTimeout(r, 20_000); wc.once('did-stop-loading', () => { clearTimeout(t); r(); }); });
    // Os sites montam a tela depois de carregar: tenta achar o campo por alguns segundos.
    let found = false;
    for (let i = 0; i < 20 && !found && !wc.isDestroyed(); i++) {
      if (i) await new Promise((r) => setTimeout(r, 250));
      found = Boolean(await wc.executeJavaScriptInIsolatedWorld(SITE_WORLD, [{ code: focusComposerScript(siteInfo(site).composer) }]).catch(() => false));
    }
    if (wc.isDestroyed()) return;
    const previous = await clipboard.readText();
    if ('text' in content) await clipboard.writeText(content.text);
    else await clipboard.write([new ClipboardItem({ 'image/png': new Blob([new Uint8Array(content.image.toPNG())], { type: 'image/png' }) })]);
    if (!found) {
      this.notice = `Não achei o campo de mensagem do ${AI_ASSISTANT_NAMES[site]} (está logado?). O conteúdo ficou na área de transferência: clique no campo e cole com Ctrl+V.`;
      this.host.push();
      return;
    }
    wc.focus();
    wc.paste();
    // Texto: devolve à área de transferência o que a pessoa tinha (a imagem fica, como no "Copiar").
    if ('text' in content) {
      const mine = content.text;
      setTimeout(() => { void clipboard.readText().then((now) => (now === mine ? clipboard.writeText(previous) : undefined)); }, 1500);
    }
    this.host.push();
  }

  private async pageText(page: { wc: WebContents }): Promise<string> {
    try {
      return String(await page.wc.executeJavaScriptInIsolatedWorld(TEXT_WORLD, [{ code: '(document.body && document.body.innerText) || ""' }]) ?? '');
    } catch {
      return ''; // página sem script (ex.: PDF): vai só título e endereço
    }
  }

  /** Trecho selecionado na página da aba ativa (botão "Trecho" da barra). */
  async attachActiveSelection(): Promise<void> {
    const page = this.host.activePage();
    if (!page) return;
    const text = String(await page.wc.executeJavaScriptInIsolatedWorld(TEXT_WORLD, [{ code: 'String(getSelection() || "")' }]).catch(() => '') ?? '');
    if (!text.trim()) {
      this.notice = 'Selecione um trecho na página primeiro.';
      this.host.push();
      return;
    }
    this.attachSelection(text, page.url);
  }

  newChat(): void {
    const site = this.site();
    if (!site) { this.service.newChat(); return; }
    const view = this.siteViewFor(site);
    this.notice = null;
    void view.webContents.loadURL(siteInfo(site).newChat).catch(() => {});
    this.host.push();
  }

  reload(): void {
    const site = this.site();
    if (site) this.siteViewFor(site).webContents.reload();
  }

  /** Leva o que está escrito no campo do assistente ativo para outro (comparar respostas). */
  async sendTo(target: AiAssistant): Promise<void> {
    const site = this.site();
    if (!site || target === site || target === 'api' || !this.assistants().includes(target)) return;
    const wc = this.siteViewFor(site).webContents;
    const text = await wc.executeJavaScriptInIsolatedWorld(SITE_WORLD, [{ code: readComposerScript(siteInfo(site).composer) }]).catch(() => null) as string | null;
    this.kv.setKv('ai.assistant', target);
    if (!text?.trim()) {
      this.notice = `Nada escrito no ${AI_ASSISTANT_NAMES[site]} para levar.`;
      this.layout();
      this.host.push();
      return;
    }
    await this.putInSite({ text: text.trim() });
  }

  /** Anexa o texto da página da aba ativa (e abre o painel). */
  async attachPage(): Promise<void> {
    const page = this.host.activePage();
    if (!page) return;
    const text = await this.pageText(page);
    if (this.site()) { await this.putInSite({ text: pageForSite(page.title, page.url, pageTextForAi(text)) }); return; }
    this.service.attach({ kind: 'page', title: page.title, url: page.url, text: pageTextForAi(text) },
      { kind: 'page', label: page.title || page.url });
    this.openPanel();
  }

  attachSelection(text: string, url: string): void {
    const t = text.trim().slice(0, 20_000);
    if (!t) return;
    if (this.site()) { void this.putInSite({ text: selectionForSite(url, t) }); return; }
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
      case 'ai:assistant': this.selectAssistant(cmd.assistant); return true;
      case 'ai:new-chat': this.newChat(); return true;
      case 'ai:reload': this.reload(); return true;
      case 'ai:attach-selection': await this.attachActiveSelection(); return true;
      case 'ai:send-to': await this.sendTo(cmd.assistant); return true;
      case 'ai:dismiss': this.notice = null; this.host.push(); return true;
      case 'ai:send-to-menu': {
        const site = this.site();
        const others = this.assistants().filter((a): a is AiSite => a !== 'api' && a !== site);
        if (!site || !others.length) return true;
        this.host.popup([
          { label: `Levar o que está escrito no ${AI_ASSISTANT_NAMES[site]} para…`, enabled: false },
          ...others.map((a) => ({ label: AI_ASSISTANT_NAMES[a], click: () => { void this.sendTo(a); } })),
        ], cmd.x, cmd.y);
        return true;
      }
      case 'settings:ai-assistants': this.setAssistants(cmd.assistants); return true;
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
        if (this.site()) {
          this.capture = null;
          this.host.push();
          await this.putInSite({ image: img });
          return true;
        }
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
    for (const [key, v] of [...this.sites]) this.dropSite(key, v);
  }
}
