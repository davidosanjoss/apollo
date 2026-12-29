import nodeCrypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, clipboard, desktopCapturer, nativeImage, nativeTheme, net, screen, WebContentsView, session, webContents, type MenuItemConstructorOptions, type Session, type WebContents } from 'electron';
import type { Bookmark, SavedTab, Store, Tab, TabGroup, Workspace } from './store';
import { withNavigation, type TabHistory } from './history';
import { AddressPopup } from './address-popup';
import { Popover } from './popover';
import { Sheet, type SheetPlace } from './sheet';
import { memorySheet } from './memory-sheet';
import { vaultSheet } from './vault/sheet';
import { GOOGLE_SUGGEST_API, SearchSuggester } from './search-suggest';
import { buildSuggestions, inlineCompletion, type InlineCompletion, type Suggestion } from '../shared/suggest';
import { effectiveTimeout, pickTabsToHibernate, type HibernationCandidate } from './hibernation';
import { FREEZE_AFTER_MIN, pickTabsToFreeze, pickTabsToThaw, type FreezeCandidate } from './freezing';
import { memoryBreakdown, parseSmapsRollup } from './memory';
import { HttpsUpgrades, httpsWarningUrl } from './privacy/https-only';
import { DANGER_CONTINUE_PREFIX, SafeBrowsing, dangerWarningUrl, type Threat } from './privacy/safe-browsing';
import { checkPasswords, type HealthEntry } from './vault/health';
import { LinkPreview } from './link-preview';
import { SiteDataCleaner } from './privacy/clear-on-close';
import { isSameProxy, parseTrace, proxyConfig } from './proxy';
import QRCode from 'qrcode';
import { detectLanguage } from './translate/detect';
import { TranslationEngine } from './translate/engine';
import { PiperEngine, type SpeechEngine } from './tts/engine';
import { SpeechReader } from './tts/speech';
import { splitSentences } from './tts/sentences';
import { VOICES, cachedBytes as voicesCachedBytes, missingBytes as voiceMissingBytes, voiceById, voiceFor } from './tts/voices';
import { LANGUAGE_NAMES, cachedBytes, missingBytes, route } from './translate/models';

/** Título de reserva para "Ler depois" (página sem título): o host. */
const hostOf = (url: string) => { try { return new URL(url).host; } catch { return url; } };

/** Só quando o usuário clica em "Testar": devolve o IP e o país vistos pelos sites. */
const PROXY_TEST_URL = process.env.APOLLO_TEST_PROXY_TEST_URL || 'https://www.cloudflare.com/cdn-cgi/trace';

function proxyErrorText(msg: string): string {
  if (/PROXY_CONNECTION_FAILED|CONNECTION_REFUSED/.test(msg)) return 'Não foi possível conectar ao proxy (endereço ou porta errados, ou ele está desligado).';
  if (/NAME_NOT_RESOLVED/.test(msg)) return 'O endereço do proxy não existe.';
  if (/TUNNEL_CONNECTION_FAILED|SOCKS/.test(msg)) return 'O proxy não conseguiu abrir a conexão.';
  if (/PROXY_AUTH|407/.test(msg)) return 'O proxy recusou o usuário e a senha.';
  return `Falhou: ${msg}`;
}
import { ALL_OFF, DEFAULT_TOGGLES, resolve as resolvePrivacy, siteOf, type Overrides, type Resolved } from './privacy/rules';
import type { BlockKind } from './privacy/blocker';
import { permissionsSheet, privacySheet } from './site-sheets';
import type { MenuModelItem } from './menu-model';
import { securePage, vaultMenu, walletMenu } from './vault/menu';
import { MODULES, parseModules } from './modules';
import { customizationsFor, hideCss, validHideSelector } from './customizations';
import { parseSpellcheck, spellcheckLanguages } from './spellcheck';

/** Mundo isolado das personalizações do usuário: vê o DOM, não vê a página nem o Apollo. */
const USER_SCRIPT_WORLD = 1001;
import { loginsFor, uriMatches } from './vault/match';
import { parseTotp, totp } from './vault/totp';
import { bgraToRgba, describeOtpauth, normalizeSecret, otpauthFromImage } from './vault/totp-setup';
import type { NewLogin, NewPasskey, UnlockedVault } from './vault/vault';
import { PasskeyBroker } from './vault/passkey-broker';
import { MATCH } from './vault/match';
import { decideSave, itemName, type SaveDecision } from './vault/save';
import { DEFAULT_GENERATOR, generatePassword } from './vault/generator';

/** O que o Browser precisa do cofre (o VaultService implementa). */
export interface VaultProvider {
  status(): 'disconnected' | 'locked' | 'unlocked';
  vault(): UnlockedVault | null;
  saveLogin(login: NewLogin): Promise<boolean | null>;
  updatePassword(id: string, password: string): Promise<boolean | null>;
  savePasskeyNew(name: string, uri: string, passkey: NewPasskey): Promise<boolean | null>;
  savePasskeyTo(id: string, passkey: NewPasskey): Promise<boolean | null>;
  updatePasskeyCounter(id: string, credentialId: string, counter: number): Promise<unknown>;
  saveTotpTo(id: string, secret: string): Promise<boolean | null>;
}

interface PendingSave {
  id: string;
  url: string;
  username: string | null;
  password: string;
  at: number;
  decision: SaveDecision | undefined; // undefined = ainda não decidido (cofre bloqueado)
}

const SAVE_PROMPT_TTL_MS = 5 * 60_000;

const CLIPBOARD_CLEAR_MS = 30_000;

/** Promessa com prazo: se o sistema não responder, segue sem ela (null). */
const within = <T>(p: Promise<T>, ms: number): Promise<T | null> =>
  Promise.race([p.catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), ms))]);
import type { RequestContext } from './network';
import { joinGroupInPlace, moveGroup, moveTab, normalize, setGroup, setPinned, type OrderTab } from './tab-order';
import { captureSessionCookies, restoreSessionCookies, type Cipher } from './session-cookies';
import { AiFeature } from './ai/feature';
import { OFFLINE_ERRORS, OfflineCopies } from './reading-offline';
import { GestureTracker } from './gestures';
import { blockedSite, FOCUS_ALLOW_MIN, FOCUS_DURATIONS, focusStatus, parseFocusSettings, type FocusSettings, type FocusStatus } from './focus';
import { newId } from './store';
import { customCss, customPalette, parseAppearance, themeSource, type Appearance } from '../shared/appearance';
import { setThemeCss } from './theme-css';
import { normalizeUrl } from '../shared/url';
import { DownloadManager } from './downloads';
import { countBookmarks, detectSources, readSource, type ImportSource } from './import/bookmarks';
import { applyUserAgent, setGoogleCompat } from './user-agent';
import { onFloatingRects } from './drag-holes';
import { clampRatio, inSplit, joinSpread, parseSplits, partnersOf, splitBounds, SPLIT_JOIN_MS, SPLIT_MAX, type Split, type SplitLayout } from './split';
import { parseReaderStyle, type ReaderStyle } from '../reader/template';
import { KdePipKeeper } from './kde-pip';
import { PIP_HAS_VIDEO, PIP_TOGGLE, PIP_WAIT_CLOSE, PIP_WORLD } from './pip';
import { DEFAULT_DOWNLOAD_KEEP_DAYS, DOWNLOAD_KEEP_DAYS, SPEECH_RATES } from '../shared/types';
import type { UpdateCheck } from './update-check';
import type { SyncService } from './sync/service';
import { otherDevices, type ApplyHooks } from './sync/local';
import { nextZoom, zoomKey, zoomPercent } from './zoom';
import { buildContextMenu, type ContextAction, type ContextInfo, type ContextItem } from './context-menu';
import type { NetworkPipeline } from './network';
import { PermissionManager, originOf } from './permissions';
import { PAGE_FIRST, shortcutFor, type ShortcutAction } from './shortcuts';
import type { MemoryReport, PageShot, PasswordHealthReport, SheetModel, ModuleId, PermissionDecision, PermissionKind, ScreenPickerInfo, ScreenSource, TotpCodeInfo, TotpSetupInfo, SpellcheckMode, PanelInfo, PrivacyFeature, ProxySettings, ProxyTestInfo, TranslateInfo, SettingsInfo, SitePrivacy, TabInfo, UiCommand, UiEvent, UiState, UpdateStatus, VaultStatusInfo } from '../shared/types';
import { GROUP_COLORS, PANEL_DEFAULT_WIDTH, PANEL_HIBERNATE_OPTIONS_MIN, PERMISSION_LABELS } from '../shared/types';
import { APOLLO_HOME, isHomeUrl } from '../shared/types';

/** Cor e ícone do espaço Anônimo na barra lateral. */
const INCOGNITO_COLOR = '#5f6368';
const INCOGNITO_ICON = '🕶️';
import { duplicateTabIds } from '../shared/duplicates';
import { FaviconCache, dataUrlBytes, decodeFavicon } from './favicon-image';
import { AppWindows } from './app-windows';
import { MiniWindows } from './mini-window';
import { BACK_ID, buildMenuModel, type MenuModel } from './app-menu';

/** Id do menu (botão direito, aba, pastas…) no menu por cima da página. */
const APP_MENU_ID = 'app-menu';
import { appName, parseApps, removeShortcut, type WebApp } from './web-apps';


const MAX_CLOSED_TABS = 25;

/** Regras salvas de uma camada, com null onde não há regra (herda). */
const nullable = (o: Overrides): Record<PrivacyFeature, boolean | null> =>
  Object.fromEntries((Object.keys(DEFAULT_TOGGLES) as PrivacyFeature[]).map((f) => [f, o[f] ?? null])) as Record<PrivacyFeature, boolean | null>;

// Só para testes: acelerar o relógio da hibernação (ver tests/e2e/hibernation.test.ts).
const minuteMs = () => Number(process.env.APOLLO_TEST_MINUTE_MS) || 60_000;
const hibernationTickMs = () => Number(process.env.APOLLO_TEST_HIBERNATION_TICK_MS) || 60_000;

interface ClosedTab {
  workspaceId: string;
  index: number;
  url: string;
  title: string;
  history: TabHistory | null;
  groupId: string | null;
}

/** Folhas que fecham ao clicar fora (cada uma com o seu botão na barra). */
type SheetKind = 'privacy' | 'permissions' | 'vault';

/**
 * Dono de workspaces, abas e do layout. Cada aba é um WebContentsView do processo
 * principal, numa sessão isolada do seu workspace, em sandbox e sem acesso à UI.
 * Abas só ganham uma view quando são ativadas (abrir o navegador não carrega tudo).
 */
export class Browser {
  private readonly views = new Map<string, WebContentsView>();
  private readonly tabByWebContents = new Map<number, string>();
  private readonly loading = new Set<string>();
  /** Workspaces com sessão configurada → promessa de "cookies de sessão restaurados". */
  private readonly sessionsReady = new Map<string, Promise<void>>();
  private readonly historyTimers = new Map<string, NodeJS.Timeout>();
  /** Abas com histórico sendo restaurado: não sobrescrever o salvo com um parcial. */
  private readonly restoring = new Set<string>();
  /** Abas com view criada esperando os cookies de sessão para carregar. */
  private readonly awaitingLoad = new Set<string>();
  private closedTabs: ClosedTab[] = [];
  /** O espaço Anônimo aberto (só na memória: os temporários são apagados ao abrir o Apollo). */
  private incognitoId: string | null = null;
  /** Workspace de onde se abriu a aba anônima: volta para ele quando o Anônimo some. */
  private incognitoFrom: string | null = null;

  // Hibernação
  /** Quando cada aba saiu da tela pela última vez. */
  private readonly lastSeen = new Map<string, number>();
  /** Abas tocando áudio/vídeo. */
  private readonly playing = new Set<string>();
  /** Abas silenciadas (vale enquanto o Apollo está aberto, também depois de hibernar e acordar). */
  private readonly muted = new Set<string>();
  /** Abas cuja página recusou sair (beforeunload) — não tentar de novo até serem vistas. */
  private readonly unloadBlocked = new Set<string>();
  /** Abas congeladas (JavaScript parado, página na memória; ver freezing.ts). */
  private readonly frozen = new Set<string>();
  private hibernationTimer: NodeJS.Timeout | null = null;

  // Privacidade
  /** Camadas salvas por workspace|site (consultadas a cada requisição: cache em memória). */
  private readonly privacyCache = new Map<string, { global: Overrides; workspace: Overrides; site: Overrides }>();
  /** Abas com a proteção pausada (temporário, até fechar). */
  private readonly pausedTabs = new Set<string>();
  private readonly blocked = new Map<string, { ads: number; trackers: number }>();
  private blockedPushTimer: NodeJS.Timeout | null = null;

  // Configurações (DNS): o index.ts aplica e informa aqui.
  private settings: Omit<SettingsInfo, 'privacy' | 'spellcheck' | 'downloadAsk' | 'historyOn' | 'searchSuggest' | 'bookmarkBar' | 'downloadKeepDays' | 'autoPip' | 'pipOnTop' | 'vaultMatch' | 'defaultBrowser' | 'googleCompat' | 'sync' | 'translateTo' | 'translateLanguages' | 'translateModelsMb' | 'ai' | 'readingOffline' | 'gestures' | 'focus' | 'speech' | 'appearance'> = {
    dns: { mode: 'secure', dohUrl: null, provider: null },
    dnsTest: { status: 'idle' },
  };

  // Monitor de memória: só mede enquanto aberto.
  private memoryTimer: NodeJS.Timeout | null = null;
  private memoryReport: MemoryReport | null = null;
  private readonly permissions: PermissionManager;

  private activeWorkspaceId: string;
  private attachedTabId: string | null = null;
  private bounds = { x: 0, y: 0, width: 0, height: 0 };
  private overlayOpen = false;
  /** Janela abrindo: a página fica à mostra até a foto dela estar na UI (desfocada atrás da janela). */
  private shotToken = 0;
  private shotWait: (() => void) | null = null;
  /** Captura em andamento: a página aparece mesmo com o diálogo da captura aberto. */
  private capturing = false;
  readonly ai: AiFeature;
  /** Ler depois: cópias offline (MHTML). */
  private readonly offline = new OfflineCopies(path.join(app.getPath('userData'), 'reading-offline'));
  /** Abas mostrando a cópia offline (sem internet): quando ela foi salva. */
  private readonly offlineTabs = new Map<string, number>();
  /** Painel de notas por site (desenhado pela UI no espaço dos painéis laterais). */
  private notesOpen = false;
  /** Gestos do mouse por aba, e o menu de contexto esperando o botão direito ser solto. */
  private readonly gestures = new Map<string, GestureTracker>();
  private readonly pendingMenus = new Map<string, () => void>();
  /** Abas novas que devem abrir direto a cópia ("Abrir a cópia salva"). */
  private readonly forceOffline = new Map<string, string>();
  private aiPageKey = '';
  private update: UpdateStatus | null = null;
  private pushScheduled = false;

  constructor(
    private readonly win: BrowserWindow,
    private readonly store: Store,
    private readonly pipeline: NetworkPipeline,
    /** null = sem chaveiro do sistema: cookies de sessão não são salvos. */
    private readonly cipher: Cipher | null = null,
  ) {
    this.permissions = new PermissionManager(store, (wc) => this.tabIdOf(wc), () => this.push(), (wc) => (wc ? this.panelIdOf(wc) : null));
    // Clique fora fecha as folhas da chave, do escudo e das permissões (ver Sheet.closeOnOutsideClick).
    const watchClicks = (wc: WebContents) => wc.on('before-mouse-event', (_e, m) => { if (m.type === 'mouseDown') this.outsideClick(wc); });
    watchClicks(win.webContents);
    app.on('web-contents-created', (_e, wc) => watchClicks(wc));
    onFloatingRects((rects) => this.emit({ type: 'drag-holes', rects }));
    this.downloads = new DownloadManager({
      dir: () => process.env.APOLLO_TEST_DOWNLOADS_DIR || app.getPath('downloads'),
      ask: () => this.store.getKv('download-ask') === '1',
      onChange: () => this.push(),
      persist: {
        load: (since) => this.store.listDownloads(since),
        save: (d) => this.store.saveDownload(d),
        remove: (id) => this.store.deleteDownload(id),
        prune: (before) => this.store.pruneDownloads(before),
        keepDays: () => this.downloadKeepDays(),
      },
    });

    this.ai = new AiFeature({
      win,
      activePage: () => {
        const t = this.activeTab();
        const wc = t ? this.views.get(t.id)?.webContents : undefined;
        if (!t || !wc || wc.isDestroyed() || !/^(https?|file):/i.test(wc.getURL())) return null;
        return { wc, title: wc.getTitle() || t.title, url: wc.getURL() };
      },
      openTab: (url) => this.createTab(this.activeWorkspaceId, url, { activate: true }),
      closeSidePanel: () => { this.closePanel(); this.notesOpen = false; },
      panelBounds: () => this.panelBounds,
      overlayOpen: () => this.overlayOpen,
      onKey: (input) => {
        const action = shortcutFor(input);
        if (!action || PAGE_FIRST.has(action)) return false; // Ctrl+F, Ctrl+R… ficam com o painel
        this.runShortcut(action);
        return true;
      },
      withPageVisible: async (fn) => {
        // Mesmo que o diálogo da captura abra no meio, a página continua à mostra até o fim.
        const hidden = this.overlayOpen;
        this.capturing = true;
        this.layout();
        if (hidden) await new Promise((r) => setTimeout(r, 120)); // um quadro pintado antes de capturar
        try { return await fn(); } finally { this.capturing = false; this.layout(); }
      },
      activeWorkspaceId: () => this.activeWorkspaceId,
      siteView: (workspaceId) => this.sideView(workspaceId),
      sessionReady: (workspaceId) => this.sessionsReady.get(workspaceId) ?? Promise.resolve(),
      popup: (items, x, y) => this.popup(items, x, y),
      push: () => this.push(),
      sendUi: (ev) => { if (ev.type === 'open-settings') this.focusUi(); this.emit(ev); },
      downloadsDir: () => process.env.APOLLO_TEST_DOWNLOADS_DIR || app.getPath('downloads'),
    }, store, cipher, store);

    // Temporários de uma execução anterior (ex.: o app caiu) não sobrevivem.
    store.deleteTemporaryWorkspaces();
    this.offline.prune(store.readingIds()); // cópias de itens que não existem mais
    store.pruneHistory();
    setGoogleCompat(store.getKv('google-compat') !== '0');

    if (store.listWorkspaces().length === 0) {
      store.createWorkspace({ id: newId(), name: 'Principal', color: '#7c5cff', home: APOLLO_HOME });
    }
    const saved = store.getKv('activeWorkspaceId');
    this.activeWorkspaceId = (saved && store.getWorkspace(saved)) ? saved : store.listWorkspaces()[0].id;
    this.ensureHasTab(this.activeWorkspaceId);

    win.on('resize', () => this.layout());
    this.applyAppearance(); // cores do tema personalizado nas folhas e menus por cima da página
    // Saiu da tela cheia pelo sistema (tecla do gerenciador de janelas): a interface volta.
    win.on('leave-full-screen', () => {
      if (!this.windowFullscreen) return;
      this.windowFullscreen = false;
      this.push();
    });
  }

  // ------------------------------------------------------------ consultas

  tabIdOf(wc: WebContents | null | undefined): string | null {
    return wc ? this.tabByWebContents.get(wc.id) ?? null : null;
  }

  tabIdOfWebContentsId(id: number | undefined): string | null {
    return id === undefined ? null : this.tabByWebContents.get(id) ?? null;
  }

  private activeWorkspace(): Workspace {
    return this.store.getWorkspace(this.activeWorkspaceId)!;
  }

  private activeTab(): Tab | null {
    const ws = this.activeWorkspace();
    return ws.activeTabId ? this.store.getTab(ws.activeTabId) : null;
  }

  // ------------------------------------------------------------ sessões

  /** Partição da sessão: persistente em disco, ou só em memória (workspace temporário). */
  private partitionOf(workspaceId: string): string {
    return this.store.getWorkspace(workspaceId)?.temporary ? `ws-temp-${workspaceId}` : `persist:ws-${workspaceId}`;
  }

  sessionFor(workspaceId: string): Session {
    const ses = session.fromPartition(this.partitionOf(workspaceId));
    if (!this.sessionsReady.has(workspaceId)) {
      this.permissions.attach(ses, workspaceId);
      this.pipeline.attach(ses, workspaceId);
      this.applySpellcheck(ses);
      this.downloads.attach(ses);
      this.watchServiceWorkers(ses, workspaceId);
      ses.setDisplayMediaRequestHandler((request, callback) => { void this.handleDisplayMedia(request, callback); });
      // Proxy antes de qualquer carga: nada sai pelo caminho errado.
      const ready = ses.setProxy(proxyConfig(this.store.getProxy(workspaceId)?.settings ?? null)).catch(() => {})
        .then(() => this.restoreCookies(ses, workspaceId));
      this.sessionsReady.set(workspaceId, ready);
      // O que ficou de sites "apagar ao fechar" (o Apollo caiu antes de apagar): sem esperar.
      void ready.then(() => this.siteCleaner.sweep(workspaceId, true)).catch(() => {});
    }
    return ses;
  }

  private async restoreCookies(ses: Session, workspaceId: string): Promise<void> {
    // Só para testes: simula um chaveiro lento (ver tests/e2e/session.test.ts).
    const delay = Number(process.env.APOLLO_TEST_SESSION_RESTORE_DELAY_MS);
    if (delay > 0) await new Promise((r) => setTimeout(r, delay));
    const data = this.cipher && this.store.loadSessionCookies(workspaceId);
    if (!data || !this.cipher) return;
    const n = await restoreSessionCookies(ses, data, this.cipher).catch(() => 0);
    if (n) console.log(`[apollo] ${n} cookies de sessão restaurados (workspace ${workspaceId})`);
  }

  // ------------------------------------------------------------ proxy por workspace

  private proxyTestState: ProxyTestInfo | null = null;
  /** Tentativas de autenticação no proxy por workspace (senha errada não vira laço infinito). */
  private readonly proxyAuthTries = new Map<string, { n: number; at: number }>();

  /**
   * Muda o proxy do workspace. `password`: string = nova senha, null = sem senha,
   * undefined = mantém a guardada. Aplica na hora (conexões abertas são fechadas).
   */
  async setWorkspaceProxy(workspaceId: string, settings: ProxySettings | null, password?: string | null): Promise<void> {
    if (!this.store.getWorkspace(workspaceId)) return;
    let secret: Buffer | null | undefined;
    if (password === null || settings === null || settings.scheme === 'direct') secret = null;
    else if (typeof password === 'string') secret = password && this.cipher ? await this.cipher.encrypt(password) : null;
    this.store.setProxy(workspaceId, settings, secret);
    this.proxyAuthTries.delete(workspaceId);
    if (this.proxyTestState?.workspaceId === workspaceId) this.proxyTestState = null;
    if (this.sessionsReady.has(workspaceId)) {
      const ses = this.sessionFor(workspaceId);
      await ses.setProxy(proxyConfig(settings)).catch(() => {});
      // O Chromium guarda a senha que funcionou: sem limpar, uma senha nova (ou errada) nem é usada.
      await ses.clearAuthCache().catch(() => {});
      await ses.closeAllConnections().catch(() => {});
      if (workspaceId === this.activeWorkspaceId) this.withActiveView((wc) => wc.reload());
    }
    this.push();
  }

  /** O proxy pediu usuário e senha: os do workspace da página (ou do proxy que pediu). */
  async proxyCredentials(wc: WebContents | null, host: string, port: number): Promise<{ username: string; password: string } | null> {
    let ws: string | undefined;
    if (wc) {
      const tabId = this.tabIdOf(wc);
      const panelId = tabId ? null : this.panelIdOf(wc);
      ws = tabId ? this.store.getTab(tabId)?.workspaceId : panelId ? this.store.getPanel(panelId)?.workspaceId : undefined;
    }
    // Sem página (service worker, downloads): o único workspace com esse proxy.
    if (!ws) {
      const same = this.store.listWorkspaces().filter((w) => isSameProxy(this.store.getProxy(w.id)?.settings ?? null, host, port));
      if (same.length !== 1) return null;
      ws = same[0].id;
    }
    const p = this.store.getProxy(ws);
    if (!p || !isSameProxy(p.settings, host, port) || !p.secret || !this.cipher) return null;
    const now = Date.now();
    const t = this.proxyAuthTries.get(ws);
    const tries = t && now - t.at < 30_000 ? t.n + 1 : 1;
    this.proxyAuthTries.set(ws, { n: tries, at: now });
    if (tries > 3) return null; // senha errada: o proxy recusa e a página mostra o erro
    try {
      return { username: p.settings.username, password: await this.cipher.decrypt(p.secret) };
    } catch {
      return null;
    }
  }

  /** "Testar": abre um endereço da Cloudflare pelo proxy do workspace e mostra o IP e o país. */
  async testWorkspaceProxy(workspaceId: string): Promise<void> {
    if (!this.store.getWorkspace(workspaceId)) return;
    this.proxyTestState = { workspaceId, status: 'testing', ip: null, country: null, error: null };
    this.push();
    const ses = this.sessionFor(workspaceId);
    await this.sessionsReady.get(workspaceId);
    const result = await new Promise<ProxyTestInfo>((resolve) => {
      const done = (r: Partial<ProxyTestInfo>) => resolve({ workspaceId, status: 'error', ip: null, country: null, error: null, ...r });
      const req = net.request({ url: PROXY_TEST_URL, session: ses, useSessionCookies: false, credentials: 'omit' });
      const timer = setTimeout(() => { req.abort(); done({ error: 'O proxy não respondeu em 15 segundos.' }); }, 15_000);
      req.on('login', (authInfo, callback) => {
        if (!authInfo.isProxy) return callback();
        void this.proxyCredentials(null, authInfo.host, authInfo.port).then((c) => (c ? callback(c.username, c.password) : callback()));
      });
      req.on('response', (res) => {
        let body = '';
        res.on('data', (chunk) => { if (body.length < 4096) body += chunk.toString(); });
        res.on('end', () => {
          clearTimeout(timer);
          if (res.statusCode === 407) return done({ error: 'O proxy recusou o usuário e a senha.' });
          if (res.statusCode !== 200) return done({ error: `Resposta inesperada (HTTP ${res.statusCode}).` });
          done({ status: 'ok', ...parseTrace(body) });
        });
      });
      req.on('error', (err) => { clearTimeout(timer); done({ error: proxyErrorText(err.message) }); });
      req.end();
    });
    if (this.proxyTestState?.workspaceId !== workspaceId) return; // mudou o proxy no meio
    this.proxyTestState = result;
    this.push();
  }

  /** Apagar ao fechar: o Apollo está fechando, então todos os sites marcados são apagados. */
  async clearSitesOnQuit(): Promise<void> {
    await Promise.all([...this.sessionsReady.keys()].map((ws) => this.siteCleaner.sweep(ws, false).catch(() => [])));
  }

  readonly siteCleaner = new SiteDataCleaner({
    shouldClear: (ws, site) => this.privacyFor(ws, site, null).toggles.clearOnClose,
    openSites: (ws) => new Set(this.store.listTabs(ws).map((t) => siteOf(t.url)).filter((s): s is string => Boolean(s))),
    session: (ws) => (this.sessionsReady.has(ws) && this.store.getWorkspace(ws) ? session.fromPartition(this.partitionOf(ws)) : null),
  });

  /** Salva os cookies de sessão de todos os workspaces abertos nesta execução. */
  async saveSessionCookies(): Promise<void> {
    if (!this.cipher) return;
    const cipher = this.cipher;
    await Promise.all([...this.sessionsReady.keys()].map(async (workspaceId) => {
      const ws = this.store.getWorkspace(workspaceId);
      if (!ws || ws.temporary) return; // excluído, ou temporário (nada vai para o disco)
      try {
        const data = await captureSessionCookies(session.fromPartition(this.partitionOf(workspaceId)), cipher);
        this.store.saveSessionCookies(workspaceId, data);
      } catch (err) {
        console.warn('[apollo] falha ao salvar cookies de sessão:', (err as Error).message);
      }
    }));
  }

  // ------------------------------------------------------------ abas

  private ensureHasTab(workspaceId: string): void {
    const ws = this.store.getWorkspace(workspaceId)!;
    const tabs = this.store.listTabs(workspaceId);
    if (tabs.length === 0) {
      this.createTab(workspaceId, ws.home, { activate: true });
    } else if (!ws.activeTabId || !tabs.some((t) => t.id === ws.activeTabId)) {
      this.store.setActiveTab(workspaceId, tabs[0].id);
    }
  }

  createTab(workspaceId: string, url: string | null, opts: { activate: boolean; afterTabId?: string | null; atEnd?: boolean }): Tab {
    const ws = this.store.getWorkspace(workspaceId)!;
    // No fim (botão +): depois da última aba, e fora do grupo dela.
    const afterId = opts.atEnd ? (this.store.listTabs(workspaceId).at(-1)?.id ?? null) : (opts.afterTabId ?? ws.activeTabId);
    const tab = this.store.insertTab({ id: newId(), workspaceId, url: url || ws.home || APOLLO_HOME, title: 'Nova aba' }, afterId);
    // Aberta a partir de uma aba de grupo EXPANDIDO: entra no grupo. Grupo recolhido: nasce
    // fora, depois do bloco dele (normalize). Ao lado de fixada: vai para depois delas.
    const after = afterId ? this.store.getTab(afterId) : null;
    const joinGroup = !opts.atEnd && after?.groupId && !after.pinned && !this.store.getGroup(after.groupId)?.collapsed ? after.groupId : null;
    this.reorder(workspaceId, (tabs) => (joinGroup ? joinGroupInPlace(tabs, tab.id, joinGroup) : normalize(tabs)));
    if (opts.activate) {
      this.store.setActiveTab(workspaceId, tab.id);
      if (workspaceId === this.activeWorkspaceId) this.showActive();
    }
    this.push();
    return tab;
  }

  private ensureView(tab: Tab): WebContentsView {
    const existing = this.views.get(tab.id);
    // Toda aba que vai aparecer passa por aqui: congelada, volta antes de desenhar.
    if (existing) { this.thaw(tab.id); return existing; }

    const view = new WebContentsView({
      webPreferences: {
        session: this.sessionFor(tab.workspaceId),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        spellcheck: true,
        // Filtros cosméticos/scriptlets do bloqueador (nada exposto à página).
        preload: path.join(__dirname, 'tab-preload.js'),
      },
    });
    view.setBackgroundColor('#ffffff');
    const wc = view.webContents;
    this.views.set(tab.id, view);
    this.tabByWebContents.set(wc.id, tab.id);
    this.wireTab(tab.id, tab.workspaceId, wc);
    if (this.muted.has(tab.id)) wc.setAudioMuted(true);
    applyUserAgent(wc, app.userAgentFallback); // antes de carregar: com as client hints
    void this.loadTab(tab, wc);
    return view;
  }

  /** Carrega a aba: espera os cookies de sessão e restaura o histórico (voltar/avançar). */
  private async loadTab(tab: Tab, wc: WebContents): Promise<void> {
    this.awaitingLoad.add(tab.id);
    try {
      await this.sessionsReady.get(tab.workspaceId);
    } finally {
      this.awaitingLoad.delete(tab.id);
    }
    if (wc.isDestroyed()) return;
    const copy = this.forceOffline.get(tab.id);
    if (copy) {
      this.forceOffline.delete(tab.id);
      const item = this.store.readingById(copy);
      if (item?.offlineAt && this.offline.has(copy)) {
        this.offlineTabs.set(tab.id, item.offlineAt);
        wc.loadURL(this.offline.urlOf(copy)).catch(() => {});
        return;
      }
    }
    const history = this.store.getTab(tab.id)?.history ?? null;
    if (history) {
      this.restoring.add(tab.id);
      try {
        await wc.navigationHistory.restore({ index: history.index, entries: history.entries });
        return;
      } catch {
        // Interrompida porque o usuário já navegou (ex.: voltar enquanto carregava):
        // a página atual é a escolha dele, não recarregar a antiga por cima.
        if (wc.isDestroyed() || wc.navigationHistory.length() > 0) return;
        // Histórico inválido para o Chromium: carrega só a URL.
      } finally {
        this.restoring.delete(tab.id);
      }
    }
    wc.loadURL(this.store.getTab(tab.id)?.url ?? tab.url).catch(() => {}); // erros tratados em did-fail-load
  }

  // ------------------------------------------------------------ histórico

  private captureHistory(tabId: string): void {
    const timer = this.historyTimers.get(tabId);
    if (timer) { clearTimeout(timer); this.historyTimers.delete(tabId); }
    const wc = this.views.get(tabId)?.webContents;
    if (!wc || wc.isDestroyed() || this.restoring.has(tabId) || !this.store.getTab(tabId)) return;
    const all = wc.navigationHistory.getAllEntries();
    // Regressão: a cópia offline (file://…mhtml) entrava no histórico e voltava ao restaurar a aba.
    const active = wc.navigationHistory.getActiveIndex();
    const entries = all.filter((e) => !this.offline.isCopyUrl(e.url));
    if (entries.length === 0) return;
    const index = Math.min(entries.length - 1, active - all.slice(0, active).filter((e) => this.offline.isCopyUrl(e.url)).length);
    this.store.setTabHistory(tabId, { index: Math.max(0, index), entries });
  }

  private scheduleHistorySave(tabId: string): void {
    if (this.historyTimers.has(tabId)) return;
    this.historyTimers.set(tabId, setTimeout(() => this.captureHistory(tabId), 1000));
  }

  /** Grava o histórico de todas as abas abertas (antes de fechar a janela). */
  flushHistory(): void {
    for (const tabId of this.views.keys()) this.captureHistory(tabId);
  }

  private wireTab(tabId: string, workspaceId: string, wc: WebContents): void {
    const update = (patch: Parameters<Store['updateTab']>[1]) => {
      this.store.updateTab(tabId, patch);
      this.scheduleHistorySave(tabId);
      this.push();
    };

    // Clique na outra metade da tela dividida: ela vira a ativa (o 'focus' nem sempre chega).
    wc.on('before-mouse-event', (_e, mouse) => {
      if (mouse.type === 'mouseDown' && this.secondaryTabIds.includes(tabId)) setImmediate(() => this.activateTab(tabId));
    });
    wc.on('page-title-updated', (_e, title) => {
      update({ title });
      if (this.historyOn(workspaceId)) this.store.setVisitTitle(workspaceId, wc.getURL(), title);
    });
    // Tela cheia pedida pela página (vídeo): o Electron põe a janela em tela cheia; a view
    // precisa cobrir a janela inteira (senão o vídeo fica preso no espaço da aba).
    wc.on('enter-html-full-screen', () => {
      this.pageFullscreenTabId = tabId;
      this.layout();
      this.push();
    });
    wc.on('leave-html-full-screen', () => {
      if (this.pageFullscreenTabId !== tabId) return;
      this.pageFullscreenTabId = null;
      if (this.windowFullscreen) this.win.setFullScreen(true); // F11 continua valendo
      this.layout();
      this.push();
    });
    // Ctrl + roda do mouse.
    wc.on('zoom-changed', (_e, dir) => this.zoom(wc, workspaceId, dir));
    wc.on('found-in-page', (_e, r) => {
      if (this.findState?.tabId !== tabId) return;
      this.findState = { ...this.findState, active: r.activeMatchOrdinal, matches: r.matches };
      this.push();
    });
    wc.on('page-favicon-updated', (_e, favicons) => update({ favicon: favicons[0] ?? null }));
    wc.on('did-navigate', (_e, url) => {
      // Código-fonte: o evento traz a URL de dentro; a aba guarda "view-source:…" (senão,
      // ao restaurar ou acordar da hibernação, abriria a página em vez do código).
      const shown = wc.getURL();
      // Cópia offline: a aba continua com o endereço original (recarregar tenta a internet).
      if (this.offline.isCopyUrl(url)) { this.push(); return; }
      this.httpsUpgrades.navigated(tabId, url);
      this.safeBrowsing.navigated(tabId, url);
      // Aviso de site perigoso: a navegação cancelada ficou no histórico logo antes; sem ela,
      // "Voltar" vai para a página de antes (e não de novo para o aviso).
      if (url.startsWith('apollo://error/?kind=danger')) {
        const h = wc.navigationHistory;
        const i = h.getActiveIndex() - 1;
        if (i >= 0 && h.getEntryAtIndex(i)?.url === new URL(url).searchParams.get('url')) h.removeEntryAtIndex(i);
      }
      // Página nova: o idioma é descoberto de novo e a tradução anterior não vale mais.
      this.pageLang.delete(tabId);
      this.translations.delete(tabId);
      // Leitura em voz alta da página que saiu: para (a nova página é outro texto).
      if (this.speech.tabId === tabId && url !== this.speechUrl) this.speech.stop();
      // Apagar ao fechar: o site passa a ter dados; o que a aba deixou para trás é conferido.
      this.siteCleaner.touch(workspaceId, url);
      this.siteCleaner.schedule(workspaceId);
      this.applyZoom(wc, workspaceId, url);
      this.visit(workspaceId, url, '');
      if (shown.startsWith('view-source:')) update({ url: shown, title: shown });
      else if (!url.startsWith('apollo://error')) update({ url });

      this.unloadBlocked.delete(tabId);
      this.permissions.cancelForTab(tabId);
      this.passkeys.cancelTab(tabId);
      this.videoTabs.delete(tabId);
      this.readerAvailable.delete(tabId);
      this.readerActive.delete(tabId);
    });
    // Parece um artigo? (um pouco depois de carregar, sem atrapalhar a página)
    wc.on('did-finish-load', () => { setTimeout(() => this.probeReader(wc, tabId), 600); });
    // Contador de bloqueios é por página. Zera no INÍCIO da navegação: as requisições
    // da página nova chegam pelo serviço de rede e podem ser contadas antes do evento
    // did-navigate (commit) — zerar ali apagava bloqueios já contados (visto no CI).
    wc.on('did-start-navigation', (details) => {
      if (details.isMainFrame && !details.isSameDocument) {
        this.blocked.delete(tabId);
        if (!this.offline.isCopyUrl(details.url)) this.offlineTabs.delete(tabId);
        if (!details.url.startsWith('apollo://error')) this.focusTabs.delete(tabId);
      }
    });
    wc.on('did-navigate-in-page', (_e, url, isMainFrame) => {
      if (!isMainFrame) return;
      update({ url });
      this.visit(workspaceId, url, wc.getTitle());
    });
    // "Continuar" no aviso de site perigoso: a página de aviso pede apollo://error/continue?url=…
    // (voltar no histórico nunca passa por aqui), e só vale com o aviso daquele site aberto.
    wc.on('will-navigate', (e) => {
      if (!e.isMainFrame || !e.url.startsWith(DANGER_CONTINUE_PREFIX)) return;
      e.preventDefault();
      const target = new URL(e.url).searchParams.get('url');
      if (target && this.safeBrowsing.continueFrom(tabId, wc.getURL(), target)) wc.loadURL(target).catch(() => {});
    });
    wc.on('did-start-loading', () => { this.loading.add(tabId); this.push(); });
    wc.on('dom-ready', () => this.applyCustomizations(wc));
    wc.on('media-started-playing', () => { this.playing.add(tabId); this.checkVideo(wc, tabId); });
    wc.on('media-paused', () => { this.playing.delete(tabId); });
    wc.on('audio-state-changed', () => this.push());
    wc.on('did-stop-loading', () => { this.loading.delete(tabId); this.push(); });

    // Sem isso, um erro de rede deixa a aba em branco.
    wc.on('did-fail-load', (_e, code, description, validatedURL, isMainFrame) => {
      if (!isMainFrame) return;
      // Site de golpe ou vírus: aviso no lugar da página (o endereço fica na barra, como no Chrome).
      const danger = this.dangerCancelled.get(tabId);
      if (danger) {
        this.dangerCancelled.delete(tabId);
        update({ url: danger.url, title: danger.threat === 'phishing' ? 'Site de golpe' : 'Site perigoso' });
        wc.loadURL(dangerWarningUrl(danger.url, danger.threat)).catch(() => {});
        return;
      }
      // Modo foco: o pipeline cancelou a navegação; a aba mostra o aviso (com o endereço do site).
      const focused = this.focusCancelled.get(tabId);
      if (focused) {
        this.focusCancelled.delete(tabId);
        this.focusTabs.set(tabId, focused);
        update({ url: focused, title: 'Modo foco' });
        const q = new URLSearchParams({ kind: 'focus', url: focused, until: String(this.focusNow().until ?? 0) });
        wc.loadURL(`apollo://error/?${q}`).catch(() => {});
        return;
      }
      // Só HTTPS: o site não tem versão segura (ou voltou para http): aviso com "continuar".
      const httpUrl = this.httpsWarn.get(tabId);
      this.httpsWarn.delete(tabId);
      const warning = httpUrl ? httpsWarningUrl(httpUrl) : this.httpsUpgrades.failed(tabId, validatedURL, code);
      if (warning) {
        update({ url: new URL(warning).searchParams.get('url')!, title: 'Site sem conexão segura' });
        wc.loadURL(warning).catch(() => {});
        return;
      }
      if (code === -3 /* ERR_ABORTED */) return;
      // Sem internet (ou site fora do ar) e a página está no "Ler depois" com cópia: mostra a cópia.
      if (OFFLINE_ERRORS.has(code)) {
        const item = this.store.readingByUrl(workspaceId, validatedURL);
        if (item?.offlineAt && this.offline.has(item.id)) {
          this.offlineTabs.set(tabId, item.offlineAt);
          update({ url: validatedURL });
          wc.loadURL(this.offline.urlOf(item.id)).catch(() => {});
          return;
        }
      }
      update({ url: validatedURL, title: 'Erro ao carregar' });
      const q = new URLSearchParams({ url: validatedURL, code: String(code), desc: description });
      wc.loadURL(`apollo://error/?${q}`).catch(() => {});
    });

    // Processo da página morreu: descarta a view; ela é recriada ao ativar.
    wc.on('render-process-gone', () => {
      this.destroyView(tabId);
      if (this.activeWorkspace().activeTabId === tabId) this.showActive();
    });

    wc.on('before-input-event', (event, input) => {
      const action = shortcutFor(input);
      if (!action || PAGE_FIRST.has(action)) return; // esses a página recebe primeiro (preload avisa se ela não usou)
      event.preventDefault();
      this.runShortcut(action);
    });
    // Gestos: o menu de contexto (que no Linux chega ao APERTAR o botão) espera o botão ser
    // solto; se virou gesto, não aparece.
    const gesture = new GestureTracker();
    this.gestures.set(tabId, gesture);
    wc.on('before-mouse-event', (event, mouse) => {
      if (!this.gesturesOn()) return;
      const r = gesture.feed(mouse);
      if (r.kind === 'consume') event.preventDefault();
      else if (r.kind === 'done') {
        event.preventDefault();
        this.pendingMenus.delete(tabId);
        if (r.action && this.activeTab()?.id === tabId) this.runShortcut(r.action);
      } else if (r.kind === 'click') {
        const show = this.pendingMenus.get(tabId);
        this.pendingMenus.delete(tabId);
        show?.();
      }
    });
    wc.on('context-menu', (_e, params) => {
      const show = () => { if (!wc.isDestroyed()) this.showPageMenu(wc, params, workspaceId, tabId); };
      if (!this.gesturesOn()) show();
      else if (gesture.pressing) this.pendingMenus.set(tabId, show);
      else if (!gesture.justGestured()) show();
    });
    // Popups (login "Entrar com o Google" etc.): a mesma identificação das abas.
    wc.on('did-create-window', (popup) => applyUserAgent(popup.webContents, app.userAgentFallback));

    wc.setWindowOpenHandler(({ url, disposition }) => {
      // "Abrir em nova aba" → aba no mesmo workspace.
      if (disposition === 'foreground-tab' || disposition === 'background-tab') {
        this.createTab(workspaceId, url, { activate: disposition === 'foreground-tab', afterTabId: tabId });
        return { action: 'deny' };
      }
      // Popups (login OAuth/SSO) abrem como janela, na MESMA sessão do workspace.
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 520,
          height: 720,
          autoHideMenuBar: true,
          webPreferences: {
            session: this.sessionFor(workspaceId),
            sandbox: true,
            contextIsolation: true,
            nodeIntegration: false,
          },
        },
      };
    });
  }

  /**
   * Fecha a página da aba (libera a memória). `graceful` (hibernação) respeita o
   * beforeunload: se a página recusar sair (formulário não enviado), ela continua viva.
   */
  private destroyView(tabId: string, graceful = false): void {
    const view = this.views.get(tabId);
    if (!view) return;
    this.captureHistory(tabId);
    this.gestures.delete(tabId);
    this.pendingMenus.delete(tabId);
    if (this.minis.has(tabId)) this.minis.release(tabId);
    this.thaw(tabId); // congelada, a página não responderia ao beforeunload
    const wc = view.webContents;
    const wcId = wc.id;
    const forget = () => {
      if (this.views.get(tabId) !== view) return;
      if (this.attachedTabId === tabId) {
        this.win.contentView.removeChildView(view);
        this.attachedTabId = null;
      }
      if (this.secondaryTabIds.includes(tabId)) {
        this.win.contentView.removeChildView(view);
        this.secondaryTabIds = this.secondaryTabIds.filter((t) => t !== tabId);
      }
      this.tabByWebContents.delete(wcId);
      this.views.delete(tabId);
      this.passkeys.cancelTab(tabId);
      this.httpsUpgrades.forget(tabId);
      this.safeBrowsing.forget(tabId);
      this.pageLang.delete(tabId);
      this.translations.delete(tabId);
      this.httpsWarn.delete(tabId);
      this.loading.delete(tabId);
      this.playing.delete(tabId);
      this.frozen.delete(tabId);
      this.push();
    };
    if (wc.isDestroyed()) return forget();
    if (!graceful) {
      forget();
      // WebContentsView não libera a página sozinho: fechar explicitamente devolve a RAM.
      wc.close();
      return;
    }
    wc.once('destroyed', forget);
    wc.once('will-prevent-unload', () => {
      // Sem preventDefault: a saída é cancelada e a página continua como estava.
      this.unloadBlocked.add(tabId);
      this.push();
    });
    wc.close({ waitForBeforeUnload: true });
  }

  // ------------------------------------------------------------ hibernação

  /** Hiberna a aba (manual ignora tempo/sempre ativa/mídia, mas nunca a aba na tela). */
  hibernateTab(tabId: string, manual = false): void {
    const tab = this.store.getTab(tabId);
    if (!tab || !this.views.has(tabId) || tabId === this.attachedTabId) return;
    if (!manual && (tab.keepAwake || this.playing.has(tabId) || this.unloadBlocked.has(tabId))) return;
    this.permissions.cancelForTab(tabId);
    this.destroyView(tabId, true);
  }

  private hibernationSoon: NodeJS.Timeout | null = null;

  /** Ao sair de uma aba/workspace: roda a hibernação logo (para "ao sair" valer na hora). */
  private scheduleHibernation(): void {
    if (this.hibernationSoon) return;
    this.hibernationSoon = setTimeout(() => { this.hibernationSoon = null; this.hibernationTick(); }, 1500);
    this.hibernationSoon.unref();
  }

  /** PSS por processo (Linux), lido em segundo plano; o cálculo usa o último valor lido. */
  private pssKb = new Map<number, number>();

  /** Relê o PSS de cada processo do Apollo (assíncrono: não trava a interface). */
  private async refreshPss(): Promise<void> {
    if (process.platform !== 'linux') return;
    const next = new Map<number, number>();
    await Promise.all(app.getAppMetrics().map(async (m) => {
      const r = parseSmapsRollup(await fs.promises.readFile(`/proc/${m.pid}/smaps_rollup`, 'utf8').catch(() => ''));
      if (r) next.set(m.pid, r.pssKb);
    }));
    this.pssKb = next;
  }

  private memoryInfo(): { usedMb: number; otherMb: number; perTab: Map<string, number> } {
    const metrics = app.getAppMetrics().map((m) => ({
      pid: m.pid,
      type: m.type,
      // Linux: PSS; Windows: memória privada; senão (ou sem leitura ainda), o residente.
      workingSetKb: this.pssKb.get(m.pid) ?? (m.memory as { privateBytes?: number }).privateBytes ?? m.memory.workingSetSize,
    }));
    const tabs = [...this.views].map(([tabId, view]) => ({
      tabId,
      pid: view.webContents.isDestroyed() ? null : view.webContents.getOSProcessId(),
    }));
    const r = memoryBreakdown(metrics, tabs);
    return { usedMb: r.totalMb, otherMb: r.otherMb, perTab: r.perTabMb };
  }

  // ------------------------------------------------------------ privacidade

  /** URL atual da página da aba (barato: sem banco). */
  tabUrlOf(tabId: string): string | null {
    const wc = this.views.get(tabId)?.webContents;
    return wc && !wc.isDestroyed() ? wc.getURL() || null : null;
  }

  privacyFor(workspaceId: string, site: string | null, tabId: string | null): Resolved {
    const key = `${workspaceId}|${site ?? ''}`;
    let layers = this.privacyCache.get(key);
    if (!layers) {
      layers = this.store.getPrivacyLayers(workspaceId, site);
      this.privacyCache.set(key, layers);
    }
    const tab: Overrides = tabId && this.pausedTabs.has(tabId) ? ALL_OFF : {};
    return resolvePrivacy({ ...layers, tab });
  }

  /** Interruptores da aba (para os filtros cosméticos). null = não é aba. */
  privacyForTab(tabId: string, url: string) {
    const tab = this.store.getTab(tabId);
    return tab ? this.privacyFor(tab.workspaceId, siteOf(url), tabId).toggles : null;
  }

  /** Interruptores para uma requisição (chamado pelo bloqueador). */
  privacyForRequest(ctx: RequestContext, sourceUrl: string | null) {
    return this.privacyFor(ctx.workspaceId, siteOf(sourceUrl), ctx.tabId).toggles;
  }

  onBlocked(ctx: RequestContext, kind: BlockKind): void {
    if (!ctx.tabId) return;
    const c = this.blocked.get(ctx.tabId) ?? { ads: 0, trackers: 0 };
    c[kind]++;
    this.blocked.set(ctx.tabId, c);
    // Páginas bloqueiam dezenas de itens por segundo: atualiza o contador no máximo 2x/s.
    if (ctx.tabId === this.attachedTabId && !this.blockedPushTimer) {
      this.blockedPushTimer = setTimeout(() => { this.blockedPushTimer = null; this.push(); }, 500);
    }
  }

  setPrivacy(scope: 'global' | 'workspace' | 'site', feature: PrivacyFeature, enabled: boolean | null, workspaceId?: string): void {
    const site = scope === 'site' ? siteOf(this.activeTab()?.url) : null;
    if (scope === 'site' && !site) return;
    const ws = scope === 'workspace' && workspaceId ? workspaceId : this.activeWorkspaceId;
    if (!this.store.getWorkspace(ws)) return;
    this.store.setPrivacyRule(scope === 'global' ? null : ws, site, feature, enabled);
    this.privacyCache.clear();
    this.withActiveView((wc) => wc.reload()); // aplica na página atual
  }

  /** Remove todas as regras de proteção do site da aba ativa (volta ao padrão). */
  resetSitePrivacy(): void {
    const site = siteOf(this.activeTab()?.url);
    if (!site) return;
    for (const f of Object.keys(DEFAULT_TOGGLES) as PrivacyFeature[]) this.store.setPrivacyRule(this.activeWorkspaceId, site, f, null);
    this.privacyCache.clear();
    this.withActiveView((wc) => wc.reload());
  }

  /** Converte o modelo de menu (menu-model.ts) em menu nativo. */
  private toTemplate(items: MenuModelItem[]): MenuItemConstructorOptions[] {
    return items.map((item): MenuItemConstructorOptions => {
      switch (item.kind) {
        case 'info': return { label: item.label, enabled: false };
        case 'separator': return { type: 'separator' };
        case 'check': return { label: item.label, type: 'checkbox', checked: item.checked, enabled: item.enabled, click: this.run(item.command) };
        case 'radio': return { label: item.label, type: 'radio', checked: item.checked, click: this.run(item.command) };
        case 'action': return { label: item.label, enabled: item.enabled, click: this.run(item.command) };
        case 'submenu': return { label: item.label, submenu: this.toTemplate(item.items) };
      }
    });
  }

  /** Qual folha o clique fora acabou de fechar (o mesmo clique no botão dela não a reabre). */
  private sheetClosedByClick: { kind: SheetKind; at: number } | null = null;
  /** O que a folha do site está mostrando. */
  private siteSheetKind: SheetKind | null = null;

  private outsideClick(target: WebContents): void {
    const closed: [Sheet | null, SheetKind | null][] = [[this.siteSheetView, this.siteSheetKind], [this.vaultSheetView, 'vault']];
    for (const [sheet, kind] of closed) {
      if (!sheet || !kind || !sheet.closeOnOutsideClick(target)) continue;
      // Só um clique na interface pode ser o do botão da própria folha (na página, não).
      this.sheetClosedByClick = target === this.win.webContents ? { kind, at: Date.now() } : null;
    }
  }

  /**
   * Botão de uma folha clicado: abre, ou fecha se ela estava aberta (o apertar do mouse já a fechou
   * e este é o mesmo clique). Clicar no botão de outra folha troca de folha.
   */
  private sheetButton(kind: SheetKind, open: () => void): void {
    const c = this.sheetClosedByClick;
    this.sheetClosedByClick = null;
    if (c && c.kind === kind && Date.now() - c.at < 600) return;
    open();
  }

  /** Escudo: proteção do site, na folha (como a janela da chave). Fica aberta ao virar um interruptor. */
  showPrivacyMenu(x: number, y: number): void {
    const info = this.sitePrivacy(this.activeTab());
    if (!info) { this.siteSheetView?.hide(); return; }
    this.siteSheetKind = 'privacy';
    this.showSiteSheet(privacySheet(info), () => this.showPrivacyMenu(x, y), x, y);
  }

  /** Engrenagem: permissões do site, na folha. */
  showPermissionsMenu(x: number, y: number): void {
    const tab = this.activeTab();
    const info = tab && this.permissions.siteInfo(tab.workspaceId, tab.url);
    if (!info) { this.siteSheetView?.hide(); return; }
    this.siteSheetKind = 'permissions';
    this.showSiteSheet(permissionsSheet(info), () => this.showPermissionsMenu(x, y), x, y);
  }

  /** Cada ação é feita e a folha se redesenha com o estado novo (o ajuste aparece na hora). */
  private showSiteSheet({ model, commands }: { model: SheetModel; commands: Map<string, UiCommand> }, refresh: () => void,
    x: number, y: number): void {
    const sheet = this.siteSheet;
    const actions = new Map([...commands].map(([k, c]) => [k, () => { this.handleCommand(c); if (sheet.isOpen) refresh(); }] as const));
    const [, height] = this.win.getContentSize();
    sheet.show(model, actions, { x: x - 8, y: y + 6, width: 400, align: 'top', maxHeight: Math.max(200, height - y - 16) }, true);
  }

  pauseTab(paused: boolean): void {
    const tab = this.activeTab();
    if (!tab) return;
    if (paused) this.pausedTabs.add(tab.id);
    else this.pausedTabs.delete(tab.id);
    this.withActiveView((wc) => wc.reload());
  }

  private sitePrivacy(tab: Tab | null): SitePrivacy | null {
    const site = siteOf(tab?.url);
    if (!tab || !site) return null;
    const { toggles, source } = this.privacyFor(tab.workspaceId, site, tab.id);
    const rules = this.store.getPrivacyLayers(tab.workspaceId, site).site;
    return {
      site,
      toggles,
      source,
      siteRules: nullable(rules),
      tabPaused: this.pausedTabs.has(tab.id),
      blocked: this.blocked.get(tab.id) ?? { ads: 0, trackers: 0 },
    };
  }

  // ------------------------------------------------------------ modo leitura

  private static readonly READER_WORLD = 1003;
  private readerCode: string | null = null;
  /** Abas cuja página parece um artigo / que estão em leitura. */
  private readonly readerAvailable = new Set<string>();
  private readonly readerActive = new Set<string>();

  private readerScript(): string {
    this.readerCode ??= fs.readFileSync(path.join(__dirname, 'reader.js'), 'utf8');
    return this.readerCode;
  }

  /**
   * Biblioteca + chamada num único script: com vários scripts, o Electron devolve o
   * resultado do primeiro (a biblioteca), não o da chamada.
   */
  private readerCall(expr: string): string {
    return `${this.readerScript()}\n;${expr}`;
  }

  private readerStyle(): ReaderStyle {
    return parseReaderStyle(this.store.getKv('reader-style'));
  }

  /** Depois de carregar: a página parece um artigo? (para mostrar o botão) */
  private probeReader(wc: WebContents, tabId: string): void {
    if (wc.isDestroyed() || !/^https?:/i.test(wc.getURL()) || this.readerActive.has(tabId)) return;
    void wc.executeJavaScriptInIsolatedWorld(Browser.READER_WORLD,
      [{ code: this.readerCall('globalThis.__apolloReader.probe()') }], false)
      .then((ok) => {
        const had = this.readerAvailable.has(tabId);
        if (ok) this.readerAvailable.add(tabId); else this.readerAvailable.delete(tabId);
        if (had !== Boolean(ok)) this.push();
      }).catch(() => {});
  }

  /** Entra (troca a página pela versão de leitura) ou sai (recarrega a original). */
  private async toggleReader(): Promise<void> {
    const tab = this.activeTab();
    const wc = tab ? this.views.get(tab.id)?.webContents : undefined;
    if (!tab || !wc || wc.isDestroyed()) return;
    if (this.readerActive.has(tab.id)) {
      this.readerActive.delete(tab.id);
      wc.reload();
      this.push();
      return;
    }
    if (!/^https?:/i.test(wc.getURL())) return;
    const r = await wc.executeJavaScriptInIsolatedWorld(Browser.READER_WORLD, [{ code: this.readerCall(`globalThis.__apolloReader.enter(${JSON.stringify(this.readerStyle())})`) }], false).catch(() => 'error');
    if (r === 'ok') this.readerActive.add(tab.id);
    this.push();
  }

  private setReaderStyle(style: ReaderStyle): void {
    this.store.setKv('reader-style', JSON.stringify(style));
    for (const tabId of this.readerActive) {
      const wc = this.views.get(tabId)?.webContents;
      if (wc && !wc.isDestroyed()) {
        void wc.executeJavaScriptInIsolatedWorld(Browser.READER_WORLD, [{ code: this.readerCall(`globalThis.__apolloReader.style(${JSON.stringify(style)})`) }], false).catch(() => {});
      }
    }
  }

  // ------------------------------------------------------------ vídeo flutuante (picture-in-picture)

  /** Abas com vídeo flutuante aberto (não hibernam). */
  private readonly pipTabs = new Set<string>();
  /** Abas que têm vídeo (para mostrar o botão). */
  private readonly videoTabs = new Set<string>();

  /** Abre/fecha o vídeo flutuante da página (gesto do usuário: o clique dele no Apollo). */
  private async togglePip(wc: WebContents, tabId: string | null): Promise<void> {
    if (wc.isDestroyed()) return;
    let r: string;
    try {
      r = String(await wc.executeJavaScriptInIsolatedWorld(PIP_WORLD, [{ code: PIP_TOGGLE }], true));
    } catch {
      return;
    }
    if (!tabId) return;
    if (r === 'opened') {
      this.pipTabs.add(tabId);
      if (this.pipOnTop()) void this.pipKeeper.ensure(true);
      // Quando o vídeo flutuante fechar (pelo ✕ dele também), o botão volta ao normal.
      void wc.executeJavaScriptInIsolatedWorld(PIP_WORLD, [{ code: PIP_WAIT_CLOSE }], false)
        .catch(() => {}).finally(() => { this.pipTabs.delete(tabId); this.push(); });
    } else if (r === 'closed') {
      this.pipTabs.delete(tabId);
    }
    this.push();
  }

  /** Clique no botão "Vídeo flutuante" que fica em cima do vídeo (preload das abas). */
  pipFromPage(wc: WebContents): void {
    const tabId = this.tabIdOf(wc);
    if (tabId) void this.togglePip(wc, tabId);
  }

  private checkVideo(wc: WebContents, tabId: string): void {
    if (wc.isDestroyed()) return;
    void wc.executeJavaScriptInIsolatedWorld(PIP_WORLD, [{ code: PIP_HAS_VIDEO }], false).then((has) => {
      const had = this.videoTabs.has(tabId);
      if (has) this.videoTabs.add(tabId); else this.videoTabs.delete(tabId);
      if (had !== Boolean(has)) this.push();
    }).catch(() => {});
  }

  /** KDE Wayland: mantém o vídeo flutuante por cima (script do KWin). */
  readonly pipKeeper = new KdePipKeeper();

  private pipOnTop(): boolean {
    return this.store.getKv('pip-on-top') !== '0';
  }

  private autoPipOn(): boolean {
    return this.store.getKv('auto-pip') === '1';
  }

  // ------------------------------------------------------------ tela cheia, imprimir, devtools

  private windowFullscreen = false;
  private pageFullscreenTabId: string | null = null;

  /** F11: janela em tela cheia sem a interface (abas, barra, laterais). */
  toggleFullscreen(): void {
    this.windowFullscreen = !this.windowFullscreen;
    this.win.setFullScreen(this.windowFullscreen);
    this.push();
  }

  private withActiveWc(fn: (wc: WebContents) => void): void {
    const tab = this.activeTab();
    const wc = tab ? this.views.get(tab.id)?.webContents : undefined;
    if (wc && !wc.isDestroyed()) fn(wc);
  }

  private print(wc: WebContents): void {
    wc.print({}, (ok, reason) => { if (!ok && reason !== 'cancelled') console.warn('[apollo] impressão falhou:', reason); });
  }

  private toggleDevTools(wc: WebContents): void {
    if (wc.isDevToolsOpened()) wc.closeDevTools();
    else wc.openDevTools({ mode: 'detach' }); // view não tem onde "acoplar": janela própria
  }

  // ------------------------------------------------------------ zoom por site

  private zoomActive(dir: 'in' | 'out' | 'reset'): void {
    const tab = this.activeTab();
    const wc = tab ? this.views.get(tab.id)?.webContents : undefined;
    if (tab && wc && !wc.isDestroyed()) this.zoom(wc, tab.workspaceId, dir);
  }

  /** Muda e guarda o zoom do site (outras abas do mesmo site no workspace acompanham). */
  private zoom(wc: WebContents, workspaceId: string, dir: 'in' | 'out' | 'reset'): void {
    const factor = dir === 'reset' ? 1 : nextZoom(wc.getZoomFactor(), dir);
    wc.setZoomFactor(factor);
    const key = zoomKey(wc.getURL());
    if (key) this.store.setZoom(workspaceId, key, factor);
    this.push();
  }

  /** Ao abrir uma página: o zoom guardado do site (o Chromium só lembra até fechar o app). */
  private applyZoom(wc: WebContents, workspaceId: string, url: string): void {
    const key = zoomKey(url);
    const factor = key ? this.store.getZoom(workspaceId, key) : 1;
    if (Math.abs(wc.getZoomFactor() - factor) > 0.001) wc.setZoomFactor(factor);
  }

  // ------------------------------------------------------------ downloads

  /** Criado no construtor: lê a lista guardada (precisa do store). */
  private readonly downloads: DownloadManager;

  private downloadKeepDays(): number {
    const v = Number(this.store.getKv('download-days') ?? DEFAULT_DOWNLOAD_KEEP_DAYS);
    return (DOWNLOAD_KEEP_DAYS as readonly number[]).includes(v) ? v : DEFAULT_DOWNLOAD_KEEP_DAYS;
  }

  // ------------------------------------------------------------ localizar na página (Ctrl+F)

  private findState: { tabId: string; text: string; active: number; matches: number } | null = null;

  private find(text: string, forward: boolean, findNext: boolean): void {
    const tab = this.activeTab();
    const wc = tab ? this.views.get(tab.id)?.webContents : undefined;
    if (!tab || !wc || wc.isDestroyed()) return;
    if (!text) { this.stopFind(); this.findState = { tabId: tab.id, text: '', active: 0, matches: 0 }; this.push(); return; }
    // Outra aba ou texto novo: começa do zero (contagem chega pelo found-in-page).
    if (this.findState?.tabId !== tab.id || this.findState.text !== text) {
      this.findState = { tabId: tab.id, text, active: 0, matches: 0 };
      findNext = false;
    }
    wc.findInPage(text, { forward, findNext, matchCase: false });
  }

  private stopFind(): void {
    const st = this.findState;
    this.findState = null;
    const wc = st ? this.views.get(st.tabId)?.webContents : undefined;
    if (wc && !wc.isDestroyed()) wc.stopFindInPage('keepSelection');
    this.push();
  }

  // ------------------------------------------------------------ favoritos (por workspace)

  /** Marca a página da aba ativa; se já for favorita, devolve a existente (não duplica). */
  private addBookmark(): Bookmark | null {
    const tab = this.activeTab();
    if (!tab || isHomeUrl(tab.url) || !/^(https?|file):/i.test(tab.url)) return null;
    const existing = this.store.findBookmark(tab.workspaceId, tab.url);
    if (existing) return existing;
    const b = this.store.addBookmark({ id: newId(), workspaceId: tab.workspaceId, title: (tab.title || tab.url).slice(0, 300),
      url: tab.url, favicon: tab.favicon });
    this.push();
    return b;
  }

  private updateBookmark(id: string, title: string, url: string, parentId?: string | null): void {
    const b = this.store.getBookmark(id);
    if (!b || b.folder) return;
    const clean = normalizeUrl(url);
    if (!clean) return;
    this.store.updateBookmark(id, { title: title.trim() || clean, url: clean });
    if (parentId !== undefined && parentId !== b.parentId) this.store.moveBookmark(id, parentId, Number.MAX_SAFE_INTEGER);
  }

  private addBookmarkFolder(title: string, parentId: string | null): void {
    this.store.addFolder({ id: newId(), workspaceId: this.activeWorkspaceId, title: title.trim().slice(0, 300), parentId });
  }

  /** Favorito: abre (na aba atual se estiver na página inicial). Pasta: abre tudo em abas. */
  private openBookmark(id: string, newTab: boolean): void {
    const b = this.store.getBookmark(id);
    if (!b) return;
    if (b.workspaceId !== this.activeWorkspaceId) this.switchWorkspace(b.workspaceId);
    if (b.folder) {
      for (const x of this.store.childBookmarks(b.workspaceId, b.id).filter((x) => !x.folder)) {
        this.createTab(b.workspaceId, x.url, { activate: false });
      }
      return;
    }
    const tab = this.activeTab();
    if (!newTab && tab && isHomeUrl(tab.url)) this.navigate(b.url);
    else this.createTab(b.workspaceId, b.url, { activate: true });
  }

  /** Ícones dos sites para os menus nativos das pastas (o menu não carrega endereços). */
  private readonly menuIcons = new FaviconCache<Electron.NativeImage>(
    async (url) => {
      const res = await this.sessionFor(this.activeWorkspaceId).fetch(url, { signal: AbortSignal.timeout(5000) });
      if (!res.ok) return null;
      const buf = Buffer.from(await res.arrayBuffer());
      return buf.length <= 1_000_000 ? buf : null;
    },
    (d) => {
      const img = d.kind === 'encoded' ? nativeImage.createFromBuffer(d.data)
        : nativeImage.createFromBitmap(d.data, { width: d.width, height: d.height });
      return img.isEmpty() ? null : img.resize({ width: 16, height: 16, quality: 'best' });
    },
  );

  /** Itens de uma pasta como menu nativo (subpastas viram submenus), com o ícone de cada site. */
  private bookmarkMenuItems(folderId: string | null, from = 0): MenuItemConstructorOptions[] {
    const all = this.store.listBookmarks(this.activeWorkspaceId);
    const icon = (favicon: string | null) => (favicon && this.menuIcons.peek(favicon)) || undefined;
    const build = (parent: string | null, skip = 0, depth = 0): MenuItemConstructorOptions[] => {
      const kids = all.filter((b) => b.parentId === parent).slice(skip);
      const items: MenuItemConstructorOptions[] = kids.map((b) => b.folder
        ? { label: `📁 ${b.title}`, submenu: depth < 12 ? build(b.id, 0, depth + 1) : [] }
        : { label: b.title || b.url, icon: icon(b.favicon), click: this.run({ type: 'bookmark:open', bookmarkId: b.id }) });
      const links = kids.filter((b) => !b.folder).length;
      if (parent && links > 1) {
        items.push({ type: 'separator' }, { label: `Abrir todos (${links}) em abas`, click: this.run({ type: 'bookmark:open', bookmarkId: parent }) });
      }
      if (!items.length) items.push({ label: '(vazia)', enabled: false });
      return items;
    };
    return build(folderId, from);
  }

  private async showBookmarkMenu(folderId: string | null, x: number, y: number, from?: number): Promise<void> {
    const ws = this.activeWorkspaceId;
    if (folderId && this.store.getBookmark(folderId)?.workspaceId !== ws) return;
    // Ícones que ainda não estão em memória: espera um pouco (só na primeira vez).
    const missing = this.store.listBookmarks(ws).flatMap((b) => (b.favicon && this.menuIcons.peek(b.favicon) === undefined ? [b.favicon] : []));
    if (missing.length) await this.menuIcons.many(missing.slice(0, 300), 600);
    if (this.activeWorkspaceId !== ws) return;
    this.popup(this.bookmarkMenuItems(folderId, from ?? 0), x, y);
  }

  /** Botão direito num favorito/pasta da barra (ou na barra vazia). */
  private showBookmarkContext(id: string | null, x: number, y: number): void {
    const b = id ? this.store.getBookmark(id) : null;
    if (id && (!b || b.workspaceId !== this.activeWorkspaceId)) return;
    const parentForNew = b ? (b.folder ? b.id : b.parentId) : null;
    const items: MenuItemConstructorOptions[] = [];
    if (b && !b.folder) {
      items.push(
        { label: 'Abrir', click: this.run({ type: 'bookmark:open', bookmarkId: b.id }) },
        { label: 'Abrir em nova aba', click: this.run({ type: 'bookmark:open', bookmarkId: b.id, newTab: true }) },
        { type: 'separator' },
        { label: 'Editar…', click: () => { this.focusUi(); this.emit({ type: 'edit-bookmark', bookmarkId: b.id }); } },
      );
    } else if (b) {
      const links = this.store.childBookmarks(b.workspaceId, b.id).filter((x) => !x.folder).length;
      items.push(
        { label: `Abrir todos (${links}) em abas`, enabled: links > 0, click: this.run({ type: 'bookmark:open', bookmarkId: b.id }) },
        { type: 'separator' },
        { label: 'Renomear…', click: () => { this.focusUi(); this.emit({ type: 'edit-bookmark', bookmarkId: b.id }); } },
      );
    }
    const tab = this.activeTab();
    const canAdd = tab && !isHomeUrl(tab.url) && /^(https?|file):/i.test(tab.url);
    items.push(
      ...(b ? [{ type: 'separator' as const }] : []),
      { label: b?.folder ? 'Adicionar esta página aqui' : 'Adicionar esta página', enabled: Boolean(canAdd), click: () => this.addBookmarkTo(parentForNew) },
      { label: b?.folder ? 'Nova subpasta…' : 'Nova pasta…', click: () => { this.focusUi(); this.emit({ type: 'new-bookmark-folder', parentId: parentForNew }); } },
      { type: 'separator' },
      ...(b ? [{ label: b.folder ? 'Excluir a pasta (e o que tem dentro)' : 'Excluir', click: this.run({ type: 'bookmark:remove', bookmarkId: b.id }) },
        { type: 'separator' as const }] : []),
      { label: 'Gerenciar favoritos…', click: () => { this.focusUi(); this.emit({ type: 'manage-bookmarks' }); } },
      { label: 'Mostrar os favoritos na barra lateral', type: 'checkbox', checked: this.bookmarkBarOn(), accelerator: 'CmdOrCtrl+Shift+B',
        click: this.run({ type: 'settings:bookmark-bar', show: !this.bookmarkBarOn() }) },
    );
    this.popup(items, x, y);
  }

  /** "Adicionar esta página" numa pasta (ou na barra), sem duplicar. */
  private addBookmarkTo(parentId: string | null): void {
    const b = this.addBookmark();
    if (b && b.parentId !== parentId) this.store.moveBookmark(b.id, parentId, Number.MAX_SAFE_INTEGER);
    this.push();
  }

  // ------------------------------------------------------------ aparência (tema)

  appearance(): Appearance {
    return parseAppearance(this.store.getKv('appearance'));
  }

  /** Claro/escuro em tudo (interface, páginas internas e sites) e as cores do personalizado. */
  private applyAppearance(a = this.appearance()): void {
    nativeTheme.themeSource = themeSource(a);
    setThemeCss(customCss(a));
    if (!this.win.isDestroyed()) this.win.setBackgroundColor(customPalette(a)?.['--bg'] ?? (nativeTheme.shouldUseDarkColors ? '#1b1c1f' : '#f4f4f2'));
  }

  setAppearance(a: Appearance): void {
    this.store.setKv('appearance', JSON.stringify(a));
    this.applyAppearance(a);
    this.push();
  }

  private bookmarkBarOn(): boolean {
    return this.store.getKv('bookmark-bar') !== '0';
  }

  // ------------------------------------------------------------ importar favoritos

  private importSources: ImportSource[] = [];
  private importCounts = new Map<string, number>();
  private importScanned = false;
  private importResult: UiState['importResult'] = null;

  /** Procura navegadores com favoritos (a interface só recebe nome e quantidade). */
  private scanImportSources(): void {
    const home = process.env.APOLLO_TEST_IMPORT_HOME; // testes: uma pasta pessoal falsa
    this.importSources = home ? detectSources({ home, platform: process.platform }) : detectSources();
    this.importCounts.clear();
    for (const s of this.importSources) {
      try { this.importCounts.set(s.id, countBookmarks(readSource(s))); } catch { this.importCounts.set(s.id, 0); }
    }
    this.importScanned = true;
    this.importResult = null;
  }

  private importBookmarks(sourceId: string, workspaceId: string): void {
    const src = this.importSources.find((s) => s.id === sourceId);
    if (!src || !this.store.getWorkspace(workspaceId)) return;
    try {
      const tree = readSource(src);
      const count = countBookmarks(tree);
      if (!count) { this.importResult = { label: src.label, count: 0, error: 'Nenhum favorito para importar.' }; return; }
      const date = new Date().toLocaleDateString('pt-BR');
      this.store.importBookmarkTree(workspaceId, `Importados do ${src.label} (${date})`, tree, newId);
      this.importResult = { label: src.label, count };
    } catch (err) {
      this.importResult = { label: src.label, count: 0, error: `Não foi possível ler os favoritos: ${(err as Error).message}` };
    }
  }

  // ------------------------------------------------------------ histórico (janela)

  private historyQuery: string | null = null; // null = janela fechada

  // ------------------------------------------------------------ compartilhar tela (Teams, Meet…)

  private screenRequest: {
    info: ScreenPickerInfo;
    callback: (streams: Electron.Streams | null) => void;
    requesterTabId: string | null;
    screens: Map<string, Electron.DesktopCapturerSource>;
    timer: NodeJS.Timeout;
  } | null = null;

  private static isWayland(): boolean {
    return process.platform === 'linux' && app.commandLine.getSwitchValue('ozone-platform') !== 'headless'
      && (process.env.XDG_SESSION_TYPE === 'wayland' || Boolean(process.env.WAYLAND_DISPLAY));
  }

  /** getDisplayMedia(): mostra o seletor do Apollo. A escolha do usuário é o consentimento. */
  private async handleDisplayMedia(request: Electron.DisplayMediaRequestHandlerHandlerRequest,
    callback: (streams: Electron.Streams | null) => void): Promise<void> {
    if (this.screenRequest || !request.videoRequested) { callback(null); return; } // um pedido por vez
    const requesterTabId = request.frame ? this.tabIdOfWebContentsId(this.webContentsIdOfFrame(request.frame)) : null;
    const sources: ScreenSource[] = [];
    const screens = new Map<string, Electron.DesktopCapturerSource>();
    if (Browser.isWayland()) {
      // No Wayland só o sistema (portal) pode listar telas/janelas: ele mostra o seletor dele.
      sources.push({ id: 'system', name: 'Tela ou janela (escolher no seletor do sistema)', kind: 'system', thumbnail: null });
    } else {
      // Prazo: um sistema que não responde não pode impedir o seletor de abrir.
      const list = await within(desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 180 } }), 4000);
      if (!list) console.warn('[apollo] não foi possível listar telas/janelas (sem resposta do sistema)');
      for (const src of list ?? []) {
        screens.set(src.id, src);
        sources.push({ id: src.id, name: src.name, kind: src.id.startsWith('screen:') ? 'screen' : 'window',
          thumbnail: src.thumbnail.isEmpty() ? null : src.thumbnail.toDataURL() });
      }
    }
    for (const [tabId, view] of this.views) {
      const wc = view.webContents;
      if (tabId === requesterTabId || wc.isDestroyed()) continue;
      const tab = this.store.getTab(tabId);
      if (!tab) continue;
      const img = await within(wc.capturePage(), 1500); // aba escondida pode não ter quadro: sem miniatura
      const thumbnail = img && !img.isEmpty() ? img.resize({ width: 320 }).toDataURL() : null;
      sources.push({ id: `tab:${tabId}`, name: tab.title || tab.url, kind: 'tab', thumbnail });
    }
    const info: ScreenPickerInfo = {
      id: newId(),
      origin: originOf(request.securityOrigin) ?? request.securityOrigin,
      audioRequested: request.audioRequested,
      systemAudio: process.platform === 'win32',
      sources,
    };
    const timer = setTimeout(() => this.pickScreen(info.id, null, false), 120_000); // sem resposta: nega
    timer.unref();
    this.screenRequest = { info, callback, requesterTabId, screens, timer };
    this.push();
  }

  private webContentsIdOfFrame(frame: Electron.WebFrameMain): number | undefined {
    for (const view of this.views.values()) {
      if (!view.webContents.isDestroyed() && view.webContents.mainFrame === frame.top) return view.webContents.id;
    }
    return undefined;
  }

  /** Abas sendo compartilhadas: precisam continuar desenhando quadros mesmo fora da tela. */
  private readonly sharedTabs = new Set<string>();
  private sharedTimer: NodeJS.Timeout | null = null;

  /** Bounds fora da área visível, do tamanho normal: o Chromium desenha, ninguém vê. */
  private offscreenBounds() {
    return { x: -(this.bounds.width + 200), y: 0, width: Math.max(this.bounds.width, 640), height: Math.max(this.bounds.height, 360) };
  }

  /**
   * Página escondida não desenha quadros, e a captura ficaria esperando para sempre.
   * Enquanto a aba é compartilhada, ela fica anexada à janela, mas fora da área visível.
   */
  private keepRendering(tabId: string): void {
    const view = this.views.get(tabId);
    if (!view) return;
    this.sharedTabs.add(tabId);
    if (this.attachedTabId !== tabId) {
      this.win.contentView.addChildView(view, 0);
      view.setBounds(this.offscreenBounds());
      view.setVisible(true);
    }
    this.sharedTimer ??= setInterval(() => this.checkSharedTabs(), 3000);
  }

  /** Compartilhamento acabou: a aba volta a ficar só na memória (ou é a da tela). */
  private checkSharedTabs(): void {
    for (const tabId of [...this.sharedTabs]) {
      const view = this.views.get(tabId);
      if (view && !view.webContents.isDestroyed() && view.webContents.isBeingCaptured()) continue;
      this.sharedTabs.delete(tabId);
      if (view && this.attachedTabId !== tabId) this.win.contentView.removeChildView(view);
    }
    if (!this.sharedTabs.size && this.sharedTimer) { clearInterval(this.sharedTimer); this.sharedTimer = null; }
  }

  pickScreen(requestId: string, sourceId: string | null, audio: boolean): void {
    const req = this.screenRequest;
    if (!req || req.info.id !== requestId) return;
    clearTimeout(req.timer);
    this.screenRequest = null;
    this.push();
    const done = (streams: Electron.Streams | null) => { try { req.callback(streams); } catch { /* pedido já encerrado */ } };
    if (!sourceId) return done(null);
    if (sourceId === 'system') {
      // Wayland: o portal do sistema mostra o seletor e devolve só a escolha do usuário.
      void desktopCapturer.getSources({ types: ['screen', 'window'] })
        .then((list) => done(list[0] ? { video: list[0] } : null))
        .catch(() => done(null));
      return;
    }
    if (sourceId.startsWith('tab:')) {
      const tabId = sourceId.slice(4);
      const wc = this.views.get(tabId)?.webContents;
      if (!wc || wc.isDestroyed()) return done(null);
      this.keepRendering(tabId);
      return done({ video: wc.mainFrame, ...(audio ? { audio: wc.mainFrame } : {}) });
    }
    const src = req.screens.get(sourceId);
    if (!src) return done(null);
    done({ video: src, ...(audio && process.platform === 'win32' ? { audio: 'loopback' as const } : {}) });
  }

  // ------------------------------------------------------------ corretor ortográfico

  /** Público: o index aplica à sessão padrão (a da interface) antes de a janela carregar. */
  applySpellcheck(ses: Session): void {
    const langs = spellcheckLanguages(parseSpellcheck(this.store.getKv('spellcheck')));
    // Lista vazia também no "desligado": o Chromium guarda os idiomas nas preferências da
    // sessão e baixaria os dicionários deles mesmo com o corretor desligado.
    ses.setSpellCheckerLanguages(langs);
    ses.setSpellCheckerEnabled(langs.length > 0);
  }

  setSpellcheck(mode: SpellcheckMode): void {
    this.store.setKv('spellcheck', mode);
    this.applySpellcheck(session.defaultSession); // a interface também tem campos de texto
    for (const wsId of this.sessionsReady.keys()) {
      if (this.store.getWorkspace(wsId)) this.applySpellcheck(session.fromPartition(this.partitionOf(wsId)));
    }
  }

  // ------------------------------------------------------------ módulos e personalizações

  isModuleOn(id: ModuleId): boolean {
    this.moduleCache ??= parseModules(this.store.getKv('modules'));
    return this.moduleCache[id];
  }

  setModule(id: ModuleId, enabled: boolean): void {
    const m = { ...parseModules(this.store.getKv('modules')), [id]: enabled };
    this.store.setKv('modules', JSON.stringify(m));
    this.moduleCache = m;
  }

  // ------------------------------------------------------------ mini janela

  private minisInstance: MiniWindows | null = null;
  get minis(): MiniWindows {
    this.minisInstance ??= new MiniWindows({
      onOpened: () => void this.pipKeeper.ensure(this.pipOnTop()),
      // Fechou pelo X: a aba volta a ser a ativa (se o workspace dela está na tela).
      onClosed: (tabId) => {
        if (this.win.isDestroyed()) return;
        const tab = this.store.getTab(tabId);
        if (tab && tab.workspaceId === this.activeWorkspaceId) this.activateTab(tabId);
        else this.push();
      },
    });
    return this.minisInstance;
  }

  /** Leva a página da aba para uma mini janela; na janela principal fica outra aba ativa. */
  private toMiniWindow(tabId: string): void {
    const tab = this.tabInActiveWorkspace(tabId);
    if (!tab || isHomeUrl(tab.url) || this.minis.has(tabId)) return;
    if (inSplit(this.splitOf(tab.workspaceId), tabId)) this.removeFromSplit(tabId);
    const view = this.ensureView(tab);
    if (this.attachedTabId === tabId) {
      this.win.contentView.removeChildView(view);
      this.attachedTabId = null;
      const tabs = this.store.listTabs(tab.workspaceId).filter((t) => t.id !== tabId && !this.minis.has(t.id));
      const idx = this.store.listTabs(tab.workspaceId).findIndex((t) => t.id === tabId);
      const next = tabs[idx] ?? tabs[idx - 1] ?? null;
      if (next) this.store.setActiveTab(tab.workspaceId, next.id);
      else this.store.setActiveTab(tab.workspaceId, this.createTab(tab.workspaceId, null, { activate: false }).id);
    }
    this.minis.show(tabId, view, tab.title);
    this.showActive();
  }

  // ------------------------------------------------------------ sites como aplicativo

  /** Atalho no menu do sistema (o index sabe como chamar o Apollo). null = sem atalho (Mac). */
  appShortcut: (a: WebApp) => string | null = () => null;

  private appWindowsInstance: AppWindows | null = null;
  get appWindows(): AppWindows {
    this.appWindowsInstance ??= new AppWindows({
      session: (ws) => this.sessionFor(ws),
      preload: path.join(__dirname, 'tab-preload.js'),
      openInBrowser: (ws, url) => {
        if (!this.store.getWorkspace(ws)) return;
        this.switchWorkspace(ws);
        this.createTab(ws, url, { activate: true });
        if (!this.win.isVisible()) this.win.show();
        this.win.focus();
      },
      // Janela principal escondida (o Apollo foi aberto só pelo aplicativo): fecha de vez.
      onAllClosed: () => { if (!this.win.isDestroyed() && !this.win.isVisible()) this.win.close(); },
    });
    return this.appWindowsInstance;
  }

  apps(): WebApp[] { return parseApps(this.store.getKv('web-apps')); }
  private saveApps(list: WebApp[]): void { this.store.setKv('web-apps', JSON.stringify(list)); this.push(); }

  /** Abre o aplicativo. false = não existe (o workspace dele também precisa existir). */
  openApp(id: string): boolean {
    const a = this.apps().find((x) => x.id === id);
    if (!a || !this.store.getWorkspace(a.workspaceId)) return false;
    this.appWindows.show(a);
    return true;
  }

  /** Instala o site da aba: nome pelo título, o maior ícone que a página oferece, atalho e janela. */
  private async installApp(tabId: string): Promise<void> {
    const tab = this.store.getTab(tabId);
    if (!tab || !/^https?:/i.test(tab.url)) return;
    const list = this.apps();
    const already = list.find((a) => a.workspaceId === tab.workspaceId && siteOf(a.url) === siteOf(tab.url));
    if (already) { this.openApp(already.id); return; }
    const a: WebApp = { id: newId().toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 24) || `app${Date.now()}`,
      name: appName(tab.title, tab.url), url: tab.url, workspaceId: tab.workspaceId, icon: null, shortcut: null };
    a.icon = await this.saveAppIcon(a.id, tabId, tab.favicon);
    try { a.shortcut = this.appShortcut(a); } catch (err) { console.warn('[apollo] atalho do aplicativo:', (err as Error).message); }
    this.saveApps([...list, a]);
    this.openApp(a.id);
  }

  /** Maior ícone da página (apple-touch-icon, ícones com tamanho, favicon), salvo em PNG 256 px. */
  private async saveAppIcon(id: string, tabId: string, favicon: string | null): Promise<string | null> {
    const wc = this.views.get(tabId)?.webContents;
    let urls: string[] = [];
    if (wc && !wc.isDestroyed()) {
      urls = await wc.executeJavaScript(`[...document.querySelectorAll('link[rel~="apple-touch-icon"], link[rel~="icon"]')]
        .map((l) => ({ href: l.href, size: Math.max(0, ...String(l.sizes?.value || '').split(/\s+/).map((s) => parseInt(s, 10) || 0)) + (l.rel.includes('apple') ? 180 : 0) }))
        .sort((x, y) => y.size - x.size).map((x) => x.href).slice(0, 4)`, true).catch(() => []) as string[];
    }
    if (favicon) urls.push(favicon);
    const session = this.sessionFor(this.store.getTab(tabId)?.workspaceId ?? this.activeWorkspaceId);
    for (const url of urls.filter((u) => typeof u === 'string' && /^(https?|data):/i.test(u))) {
      try {
        const bytes = url.startsWith('data:') ? dataUrlBytes(url)
          : Buffer.from(await (await session.fetch(url, { signal: AbortSignal.timeout(5000) })).arrayBuffer());
        const d = bytes && bytes.length < 2_000_000 ? decodeFavicon(bytes) : null;
        if (!d) continue;
        const img = d.kind === 'encoded' ? nativeImage.createFromBuffer(d.data) : nativeImage.createFromBitmap(d.data, { width: d.width, height: d.height });
        if (img.isEmpty()) continue;
        const dir = path.join(app.getPath('userData'), 'web-apps');
        fs.mkdirSync(dir, { recursive: true });
        const file = path.join(dir, `${id}.png`);
        fs.writeFileSync(file, img.resize({ width: 256, height: 256, quality: 'best' }).toPNG());
        return file;
      } catch { /* tenta o próximo */ }
    }
    return null;
  }

  private removeApp(id: string): void {
    const list = this.apps();
    const a = list.find((x) => x.id === id);
    if (!a) return;
    this.appWindows.close(id);
    removeShortcut(a.shortcut, a.icon);
    this.saveApps(list.filter((x) => x.id !== id));
  }

  // ------------------------------------------------------------ prévia de link

  private previewInstance: LinkPreview | null = null;
  get preview(): LinkPreview {
    this.previewInstance ??= new LinkPreview(this.win, {
      session: (ws) => this.sessionFor(ws),
      preload: path.join(__dirname, 'tab-preload.js'),
      onChange: () => this.push(),
      openTab: (ws, url) => { this.preview.close(); this.createTab(ws, url, { activate: true }); },
    });
    return this.previewInstance;
  }

  /** Abre a prévia (Shift+Alt+clique ou botão direito no link). */
  openPreview(url: string, workspaceId: string): void {
    if (!this.store.getWorkspace(workspaceId)) return;
    this.focusUi(); // a moldura é um diálogo da interface
    this.preview.open(url, workspaceId);
  }

  /** Workspace da página (aba ou painel) que pediu algo. */
  workspaceOfPage(wc: WebContents): string | null {
    const tabId = this.tabIdOf(wc);
    if (tabId) return this.store.getTab(tabId)?.workspaceId ?? null;
    const panelId = this.panelIdOf(wc);
    return panelId ? this.store.getPanel(panelId)?.workspaceId ?? null : null;
  }

  // ------------------------------------------------------------ elementos escondidos

  private hiddenCache: Record<string, string[]> | null = null;
  private hiddenAll(): Record<string, string[]> {
    if (!this.hiddenCache) {
      try { this.hiddenCache = JSON.parse(this.store.getKv('hidden-elements') ?? '{}') as Record<string, string[]>; } catch { this.hiddenCache = {}; }
    }
    return this.hiddenCache;
  }
  private saveHidden(): void { this.store.setKv('hidden-elements', JSON.stringify(this.hiddenAll())); }

  /** Seletores escondidos pelo usuário no site do endereço. */
  hiddenSelectors(url: string | null | undefined): string[] {
    const site = siteOf(url);
    return site ? this.hiddenAll()[site] ?? [] : [];
  }

  /** O seletor de elementos escolheu algo: esconde já e guarda para o site (todas as abas e workspaces). */
  hideElement(wc: WebContents, raw: unknown): void {
    const selector = validHideSelector(raw);
    const site = siteOf(wc.getURL());
    if (!selector || !site) return;
    const all = this.hiddenAll();
    const list = all[site] ?? [];
    if (!list.includes(selector)) all[site] = [...list, selector].slice(-200);
    this.saveHidden();
    void wc.insertCSS(hideCss([selector]), { cssOrigin: 'user' }).catch(() => {});
    this.push();
  }

  private unhideElements(wc: WebContents): void {
    const site = siteOf(wc.getURL());
    if (!site || !this.hiddenAll()[site]) return;
    delete this.hiddenAll()[site];
    this.saveHidden();
    wc.reload(); // o CSS já aplicado só sai recarregando
    this.push();
  }

  /** CSS como estilo de usuário; JS num mundo isolado próprio (DOM sim; página e Apollo não). */
  private applyCustomizations(wc: WebContents): void {
    if (wc.isDestroyed()) return;
    // Elementos escondidos pelo usuário (valem mesmo com as personalizações desligadas).
    const hidden = this.hiddenSelectors(wc.mainFrame.url);
    if (hidden.length) void wc.insertCSS(hideCss(hidden), { cssOrigin: 'user' }).catch(() => {});
    if (!this.isModuleOn('customizations')) return;
    for (const c of customizationsFor(this.store.listCustomizations(), wc.mainFrame.url)) {
      if (c.css.trim()) void wc.insertCSS(c.css, { cssOrigin: 'user' }).catch(() => {});
      if (c.js.trim()) {
        void wc.executeJavaScriptInIsolatedWorld(USER_SCRIPT_WORLD, [{ code: c.js }])
          .catch((err: Error) => console.warn(`[apollo] personalização "${c.name}" falhou:`, err.message));
      }
    }
  }

  // ------------------------------------------------------------ painéis laterais

  private static mobileUA(): string {
    return `Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${process.versions.chrome} Mobile Safari/537.36`;
  }

  addPanel(url: string, workspaceId: string, mobile: boolean): void {
    if (!this.store.getWorkspace(workspaceId)) return;
    const p = this.store.createPanel({ id: newId(), workspaceId, url, mobile });
    this.openPanel(p.id);
  }

  togglePanel(id: string): void {
    if (this.activePanelId === id) this.closePanel();
    else this.openPanel(id);
  }

  private ensurePanelView(id: string): WebContentsView | null {
    const existing = this.panelViews.get(id);
    if (existing && !existing.webContents.isDestroyed()) return existing;
    const p = this.store.getPanel(id);
    if (!p) return null;
    const view = this.sideView(p.workspaceId, p.mobile);
    const wc = view.webContents;
    wc.on('page-title-updated', (_e, title) => { this.store.updatePanel(id, { title }); this.push(); });
    wc.on('page-favicon-updated', (_e, icons) => { this.store.updatePanel(id, { favicon: icons[0] ?? null }); this.push(); });
    wc.on('render-process-gone', () => this.destroyPanelView(id));
    wc.on('dom-ready', () => this.applyCustomizations(wc));
    this.panelViews.set(id, view);
    void this.sessionsReady.get(p.workspaceId)?.then(() => { if (!wc.isDestroyed()) wc.loadURL(p.url).catch(() => {}); });
    return view;
  }

  /**
   * Página ao lado (painel lateral ou assistente do painel de IA) com os logins do workspace:
   * atalhos do navegador, menu de contexto, links "nova aba" viram abas e pop-ups (login com
   * Google etc.) abrem numa janelinha com a mesma sessão.
   */
  private sideView(workspaceId: string, mobile = false): WebContentsView {
    const view = new WebContentsView({
      webPreferences: {
        session: this.sessionFor(workspaceId), // logins do workspace escolhido
        sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, spellcheck: true,
        preload: path.join(__dirname, 'tab-preload.js'),
      },
    });
    view.setBackgroundColor('#ffffff');
    const wc = view.webContents;
    applyUserAgent(wc, mobile ? Browser.mobileUA() : app.userAgentFallback, mobile);
    wc.on('before-input-event', (event, input) => {
      const action = shortcutFor(input);
      if (!action || PAGE_FIRST.has(action)) return; // esses a página recebe primeiro (preload avisa se ela não usou)
      event.preventDefault();
      this.runShortcut(action);
    });
    wc.on('context-menu', (_e, params) => this.showPageMenu(wc, params, workspaceId, null));
    wc.setWindowOpenHandler(({ url, disposition }) => {
      // Link "nova aba": abre como aba no workspace da página.
      if (disposition === 'foreground-tab' || disposition === 'background-tab' || disposition === 'new-window') {
        if (/^https?:/i.test(url)) {
          this.switchWorkspace(workspaceId);
          this.createTab(workspaceId, url, { activate: true });
        }
        return { action: 'deny' };
      }
      return { action: 'allow', overrideBrowserWindowOptions: { width: 520, height: 720, autoHideMenuBar: true,
        webPreferences: { session: this.sessionFor(workspaceId), sandbox: true, contextIsolation: true, nodeIntegration: false } } };
    });
    return view;
  }

  openPanel(id: string): void {
    const view = this.ensurePanelView(id);
    if (!view) return;
    this.ai.close(); // um painel por vez
    this.notesOpen = false;
    if (this.activePanelId && this.activePanelId !== id) {
      this.hidePanelView(this.activePanelId);
      this.panelClosedAt.set(this.activePanelId, Date.now());
    }
    this.panelClosedAt.delete(id);
    if (this.activePanelId !== id) this.win.contentView.addChildView(view);
    this.activePanelId = id;
    this.layoutPanel();
    this.push();
  }

  closePanel(): void {
    if (!this.activePanelId) return;
    const id = this.activePanelId;
    this.hidePanelView(id); // continua vivo (mensagens seguem chegando), salvo regra de hibernar
    this.activePanelId = null;
    this.panelClosedAt.set(id, Date.now());
    if (this.store.getPanel(id)?.hibernateMin === 0) this.hibernateClosedPanels(Date.now());
    this.push();
  }

  /** Hiberna (descarrega) um painel; ele continua no trilho e recarrega ao abrir. */
  hibernatePanel(id: string): void {
    if (this.activePanelId === id) this.closePanel();
    this.destroyPanelView(id);
  }

  /** Painéis fechados há mais tempo que a regra deles (nunca os que tocam áudio). */
  private hibernateClosedPanels(now: number): void {
    for (const p of this.store.listPanels()) {
      const v = this.panelViews.get(p.id);
      if (!v || p.id === this.activePanelId || p.hibernateMin === null || v.webContents.isDestroyed()) continue;
      if (v.webContents.isCurrentlyAudible()) continue;
      const closedAt = this.panelClosedAt.get(p.id) ?? now;
      if (now - closedAt >= p.hibernateMin * minuteMs()) this.destroyPanelView(p.id);
    }
  }

  private hidePanelView(id: string): void {
    const v = this.panelViews.get(id);
    if (v) this.win.contentView.removeChildView(v);
  }

  private destroyPanelView(id: string): void {
    this.permissions.cancelForPanel(id);
    const v = this.panelViews.get(id);
    if (!v) return;
    if (this.activePanelId === id) { this.win.contentView.removeChildView(v); this.activePanelId = null; }
    this.panelViews.delete(id);
    if (!v.webContents.isDestroyed()) v.webContents.close();
    this.push();
  }

  removePanel(id: string): void {
    this.destroyPanelView(id);
    this.store.deletePanel(id);
    this.push();
  }

  setPanel(id: string, patch: { width?: number; mobile?: boolean; hibernateMin?: number | null }): void {
    const p = this.store.getPanel(id);
    if (!p) return;
    this.store.updatePanel(id, patch);
    if (patch.mobile !== undefined && patch.mobile !== p.mobile) {
      // Trocar o user agent exige recarregar: recria a view com o novo modo.
      const wasOpen = this.activePanelId === id;
      this.destroyPanelView(id);
      if (wasOpen) this.openPanel(id);
    }
    this.push();
  }

  private layoutPanel(): void {
    this.ai.layout();
    const id = this.activePanelId;
    const view = id ? this.panelViews.get(id) : null;
    if (!view) return;
    view.setVisible(!this.overlayOpen && this.panelBounds.width > 0);
    view.setBounds(this.panelBounds);
  }

  showPanelMenu(id: string, x: number, y: number): void {
    const p = this.store.getPanel(id);
    if (!p) return;
    const wsName = this.store.getWorkspace(p.workspaceId)?.name ?? '';
    this.popup([
      { label: `${p.title || p.url} — sessão do workspace ${wsName}`, enabled: false },
      { type: 'separator' },
      { label: 'Recarregar', enabled: this.panelViews.has(id), click: () => this.panelViews.get(id)?.webContents.reload() },
      { label: 'Versão para celular', type: 'checkbox', checked: p.mobile, click: this.run({ type: 'panel:set', panelId: id, mobile: !p.mobile }) },
      // Largura: arrastando a borda esquerda do painel (salva por painel).
      { label: `Voltar à largura padrão (${PANEL_DEFAULT_WIDTH} px)`, enabled: p.width !== PANEL_DEFAULT_WIDTH,
        click: this.run({ type: 'panel:set', panelId: id, width: PANEL_DEFAULT_WIDTH }) },
      { type: 'separator' },
      { label: 'Hibernar agora (libera a memória)', enabled: this.panelViews.has(id), click: this.run({ type: 'panel:hibernate', panelId: id }) },
      { label: 'Hibernar quando fechado', submenu: PANEL_HIBERNATE_OPTIONS_MIN.map((m) => ({
        label: m === null ? 'Nunca (sempre ativo — mensagens chegam)' : m === 0 ? 'Ao fechar' : m < 60 ? `Após ${m} min fechado` : `Após ${m / 60} h fechado`,
        type: 'radio' as const, checked: p.hibernateMin === m,
        click: this.run({ type: 'panel:set', panelId: id, hibernateMin: m }),
      })) },
      { type: 'separator' },
      // Permissões do site do painel (também perguntadas na barra quando o painel está aberto).
      ...(() => {
        const origin = originOf(p.url);
        if (!origin) return [];
        const kinds: PermissionKind[] = ['media-video', 'media-audio', 'notifications'];
        return [{ label: 'Permissões', submenu: kinds.map((kind) => {
          const cur = this.store.getPermission(p.workspaceId, origin, kind);
          const set = (decision: PermissionDecision | null) => () => {
            this.permissions.set(p.workspaceId, origin, kind, decision);
            if (kind === 'notifications') this.panelViews.get(id)?.webContents.reload(); // o site relê a permissão
          };
          return { label: PERMISSION_LABELS[kind], submenu: [
            { label: 'Permitir', type: 'radio' as const, checked: cur === 'allow', click: set('allow') },
            { label: 'Bloquear', type: 'radio' as const, checked: cur === 'deny', click: set('deny') },
            { label: 'Perguntar', type: 'radio' as const, checked: cur === null, click: set(null) },
          ] };
        }) }, { type: 'separator' as const }];
      })(),
      { label: 'Remover painel', click: this.run({ type: 'panel:remove', panelId: id }) },
    ], x, y);
  }

  private panelsInfo(): PanelInfo[] {
    return this.store.listPanels().map((p) => ({ ...p, loaded: this.panelViews.has(p.id) }));
  }

  // ------------------------------------------------------------ monitor de memória

  toggleMemoryMonitor(open: boolean): void {
    if (open && !this.memoryTimer) {
      this.memoryTimer = setInterval(() => void this.refreshMemory(), 2000);
      void this.refreshMemory();
    } else if (!open && this.memoryTimer) {
      clearInterval(this.memoryTimer);
      this.memoryTimer = null;
      this.memoryReport = null;
    }
    this.push();
  }

  private async refreshMemory(): Promise<void> {
    await this.refreshPss();
    if (!this.memoryTimer) return; // o monitor fechou enquanto lia
    const { usedMb, otherMb, perTab } = this.memoryInfo();
    const tabs = this.store.listWorkspaces().flatMap((ws) => this.store.listTabs(ws.id).map((t) => ({
      id: t.id,
      workspaceId: ws.id,
      title: t.title || t.url,
      favicon: t.favicon,
      mb: perTab.has(t.id) ? Math.round(perTab.get(t.id)!) : null,
      home: isHomeUrl(t.url) && !this.views.has(t.id),
      visible: t.id === this.attachedTabId,
      keepAwake: t.keepAwake,
      playing: this.playing.has(t.id) || Boolean(this.views.get(t.id)?.webContents.isCurrentlyAudible()),
    })));
    tabs.sort((a, b) => (b.mb ?? -1) - (a.mb ?? -1));
    this.memoryReport = {
      totalMb: Math.round(usedMb),
      otherMb: Math.round(otherMb),
      limitMb: Number(this.store.getKv('memoryLimitMb')) || 0,
      tabs,
    };
    this.push();
  }

  /** Mostra a aba, trocando de workspace se preciso. */
  /** É a página de uma aba ou painel (não a interface nem um popup)? */
  isPageWebContents(wc: WebContents): boolean {
    return this.tabIdOf(wc) !== null || this.panelIdOf(wc) !== null;
  }

  private panelIdOf(wc: WebContents): string | null {
    for (const [id, view] of this.panelViews) if (view.webContents === wc) return id;
    return null;
  }

  /** Estado das notificações para a página que está carregando (aba ou painel). */
  /**
   * Impressão digital: semente do ruído para a página (aba ou painel), ou null se a proteção
   * está desligada para o site. Muda por site e a cada vez que o Apollo abre.
   */
  fingerprintSeed(wc: WebContents, url: string): number | null {
    const site = siteOf(url);
    const tabId = this.tabIdOf(wc);
    const panelId = tabId ? null : this.panelIdOf(wc);
    const ws = tabId ? this.store.getTab(tabId)?.workspaceId : panelId ? this.store.getPanel(panelId)?.workspaceId : undefined;
    if (!site || !ws || !this.privacyFor(ws, site, tabId).toggles.fingerprinting) return null;
    return nodeCrypto.createHmac('sha256', this.fingerprintKey).update(`${ws}\n${site}`).digest().readUInt32LE(0);
  }

  private readonly fingerprintKey = nodeCrypto.randomBytes(32);

  notificationState(wc: WebContents, url: string): 'ask' | 'allow' | 'deny' | null {
    const origin = originOf(url);
    const tabId = this.tabIdOf(wc);
    const panelId = tabId ? null : this.panelIdOf(wc);
    const ws = tabId ? this.store.getTab(tabId)?.workspaceId : panelId ? this.store.getPanel(panelId)?.workspaceId : undefined;
    return origin && ws ? this.permissions.notificationState(ws, origin) : null;
  }

  // Notificações criadas pelo service worker do site (registration.showNotification).
  private readonly swWired = new WeakSet<Electron.ServiceWorkerMain>();
  /** Testes: service workers em que o preload do Apollo carregou (por escopo). */
  readonly swPreloaded = new Set<string>();

  private watchServiceWorkers(ses: Session, workspaceId: string): void {
    ses.registerPreloadScript({ type: 'service-worker', id: 'apollo-sw', filePath: path.join(__dirname, 'sw-preload.js') });
    ses.serviceWorkers.on('running-status-changed', ({ versionId, runningStatus }) => {
      if (runningStatus !== 'starting' && runningStatus !== 'running') return;
      const worker = ses.serviceWorkers.getWorkerFromVersionID(versionId);
      if (!worker || this.swWired.has(worker)) return;
      this.swWired.add(worker);
      worker.ipc.on('apollo:sw-notification-click', () => this.showFromServiceWorker(workspaceId, worker.scope));
      worker.ipc.on('apollo:sw-preload-loaded', () => { this.swPreloaded.add(worker.scope); });
    });
  }

  /** Clique numa notificação do service worker: a aba do site (a mais recente), o painel, ou uma aba nova. */
  showFromServiceWorker(workspaceId: string, scope: string): void {
    const origin = originOf(scope);
    if (!origin || !this.store.getWorkspace(workspaceId)) return;
    const tab = this.store.listTabs(workspaceId).filter((t) => originOf(t.url) === origin)
      .sort((a, b) => (this.lastSeen.get(b.id) ?? 0) - (this.lastSeen.get(a.id) ?? 0))[0];
    const panel = tab ? null : this.store.listPanels().find((p) => p.workspaceId === workspaceId && originOf(p.url) === origin);
    if (tab) this.revealTab(tab.id);
    else if (panel) { if (this.activePanelId !== panel.id) this.openPanel(panel.id); }
    else { this.switchWorkspace(workspaceId); this.createTab(workspaceId, scope, { activate: true }); }
    if (this.win.isMinimized()) this.win.restore();
    this.win.show();
    this.win.focus();
  }

  /** Clicou numa notificação: mostra a aba (mesmo em outro workspace) ou abre o painel. */
  showFromNotification(wc: WebContents): void {
    const tabId = this.tabIdOf(wc);
    const panelId = tabId ? null : this.panelIdOf(wc);
    if (tabId) this.revealTab(tabId);
    else if (panelId && this.activePanelId !== panelId) this.openPanel(panelId);
    else if (!panelId) return;
    if (this.win.isMinimized()) this.win.restore();
    this.win.show();
    this.win.focus();
  }

  revealTab(tabId: string): void {
    const tab = this.store.getTab(tabId);
    if (!tab) return;
    this.switchWorkspace(tab.workspaceId);
    this.activateTab(tabId);
  }

  private hibernationCandidates(perTab: Map<string, number>, now: number): HibernationCandidate[] {
    const out: HibernationCandidate[] = [];
    for (const [tabId, view] of this.views) {
      const tab = this.store.getTab(tabId);
      const wc = view.webContents;
      if (!tab || wc.isDestroyed()) continue;
      out.push({
        id: tabId,
        workspaceId: tab.workspaceId,
        alive: true,
        // Na mini janela a página está à mostra (nunca hiberna).
        visible: tabId === this.attachedTabId || this.secondaryTabIds.includes(tabId) || this.minis.has(tabId),
        keepAwake: tab.keepAwake,
        playingMedia: this.playing.has(tabId) || wc.isCurrentlyAudible() || wc.isBeingCaptured() || this.pipTabs.has(tabId),
        unloadBlocked: this.unloadBlocked.has(tabId),
        lastSeenAt: this.lastSeen.get(tabId) ?? now,
        memoryMb: perTab.get(tabId) ?? null,
        workspaceVisible: tab.workspaceId === this.activeWorkspaceId,
      });
    }
    return out;
  }

  /** Uma rodada: decide e hiberna. Barata quando não há abas em segundo plano. */
  hibernationTick(now = Date.now()): string[] {
    this.freezeTick(now);
    if (!this.isModuleOn('hibernation')) return [];
    this.hibernateClosedPanels(now);
    if (this.views.size <= 1) return [];
    const limit = Number(this.store.getKv('memoryLimitMb')) || null;
    const { usedMb, perTab } = limit ? this.memoryInfo() : { usedMb: 0, perTab: new Map<string, number>() };
    const ids = pickTabsToHibernate(this.hibernationCandidates(perTab, now), {
      timeoutMin: (t) => {
        const ws = this.store.getWorkspace(t.workspaceId);
        return ws ? effectiveTimeout(ws.hibernateAfterMin, ws.hiddenHibernateMin, t.workspaceVisible) : null;
      },
      memoryLimitMb: limit,
      memoryUsedMb: usedMb,
    }, now, minuteMs());
    for (const id of ids) this.hibernateTab(id);
    if (limit) void this.refreshPss(); // números atuais para a próxima rodada
    return ids;
  }

  // ------------------------------------------------------------ congelar abas paradas

  private freezeCandidates(now: number): FreezeCandidate[] {
    const out: FreezeCandidate[] = [];
    for (const [tabId, view] of this.views) {
      const tab = this.store.getTab(tabId);
      const wc = view.webContents;
      if (!tab || wc.isDestroyed()) continue;
      const origin = originOf(tab.url);
      out.push({
        id: tabId,
        alive: true,
        visible: tabId === this.attachedTabId || this.secondaryTabIds.includes(tabId) || this.minis.has(tabId)
          || this.sharedTabs.has(tabId),
        keepAwake: tab.keepAwake,
        playingMedia: this.playing.has(tabId) || wc.isCurrentlyAudible() || wc.isBeingCaptured() || this.pipTabs.has(tabId),
        notifies: origin !== null && this.permissions.notificationState(tab.workspaceId, origin) === 'allow',
        frozen: this.frozen.has(tabId),
        lastSeenAt: this.lastSeen.get(tabId) ?? now,
      });
    }
    return out;
  }

  /** Uma rodada: congela as paradas há tempo e descongela as que voltaram a precisar rodar. */
  freezeTick(now = Date.now()): string[] {
    const tabs = this.freezeCandidates(now);
    for (const id of pickTabsToThaw(tabs)) this.thaw(id);
    if (!this.isModuleOn('freezing')) {
      for (const id of [...this.frozen]) this.thaw(id);
      return [];
    }
    const ids = pickTabsToFreeze(tabs, now, FREEZE_AFTER_MIN, minuteMs());
    for (const id of ids) this.setLifecycle(id, 'frozen');
    return ids;
  }

  private thaw(tabId: string): void {
    if (this.frozen.has(tabId)) this.setLifecycle(tabId, 'active');
  }

  /** Congela/descongela pelo protocolo do DevTools (o mesmo que o Chrome usa nas abas em segundo plano). */
  private setLifecycle(tabId: string, state: 'frozen' | 'active'): void {
    const wc = this.views.get(tabId)?.webContents;
    if (state === 'active') this.frozen.delete(tabId);
    if (!wc || wc.isDestroyed()) return;
    try {
      if (!wc.debugger.isAttached()) wc.debugger.attach('1.3');
    } catch {
      return; // DevTools aberto: fica como está
    }
    if (state === 'frozen') this.frozen.add(tabId);
    void wc.debugger.sendCommand('Page.setWebLifecycleState', { state }).catch(() => {
      if (state === 'frozen') this.frozen.delete(tabId); // a página recusou (ex.: está à mostra)
    });
  }

  /** Mostra a aba ativa do workspace ativo (criando a view se preciso). */
  // ------------------------------------------------------------ tela dividida

  private splitsCache: Record<string, Split> | null = null;
  /** As outras partes da tela dividida (anexadas ao lado da aba ativa). */
  private secondaryTabIds: string[] = [];

  private splits(): Record<string, Split> {
    this.splitsCache ??= parseSplits(this.store.getKv('splits'));
    return this.splitsCache;
  }

  private saveSplits(): void {
    this.store.setKv('splits', JSON.stringify(this.splits()));
  }

  private splitOf(workspaceId: string): Split | undefined {
    const s = this.splits()[workspaceId];
    if (!s) return undefined;
    // Aba que sumiu (fechada, movida): sai da divisão; com uma só, a divisão acaba.
    const alive = s.tabs.filter((t) => this.store.getTab(t)?.workspaceId === workspaceId);
    if (alive.length !== s.tabs.length) {
      if (alive.length < 2) delete this.splits()[workspaceId];
      else s.tabs = alive;
      this.saveSplits();
      return alive.length < 2 ? undefined : s;
    }
    return s;
  }

  /**
   * Põe `tabId` na tela dividida da aba ativa (até 4 partes); sem divisão, as duas lado a lado
   * (a ativa à esquerda). A quarta parte arruma tudo em grade (4 colunas ficam estreitas demais).
   */
  private openSplit(tabId: string): void {
    const active = this.activeTab();
    const other = this.store.getTab(tabId);
    if (!active || !other || other.id === active.id || other.workspaceId !== active.workspaceId) return;
    const current = this.splitOf(active.workspaceId);
    if (current && current.tabs.includes(active.id)) {
      if (current.tabs.includes(tabId) || current.tabs.length >= SPLIT_MAX) return;
      current.tabs.push(tabId);
      if (current.tabs.length === SPLIT_MAX) current.layout = 'grid';
    } else {
      // A outra aba estava em outra divisão do workspace: aquela acaba (uma divisão por workspace).
      this.splits()[active.workspaceId] = { tabs: [active.id, other.id], ratio: 0.5, rowRatio: 0.5, layout: 'columns' };
    }
    this.saveSplits();
    this.showActive();
    this.animateJoin();
  }

  /** Tira uma aba da tela dividida (com uma só sobrando, a divisão acaba). */
  private removeFromSplit(tabId: string): void {
    const s = this.splitOf(this.activeWorkspaceId);
    if (!s || !s.tabs.includes(tabId)) return;
    s.tabs = s.tabs.filter((t) => t !== tabId);
    if (s.tabs.length < 2) delete this.splits()[this.activeWorkspaceId];
    this.saveSplits();
    this.showActive();
  }

  private setSplitLayout(layout: SplitLayout): void {
    const s = this.splitOf(this.activeWorkspaceId);
    if (!s || s.layout === layout) return;
    s.layout = layout;
    this.saveSplits();
    this.layout();
    this.push();
  }

  /** Início da animação das metades se juntando (null: parada). */
  private joinStart: number | null = null;
  private joinTimer: ReturnType<typeof setInterval> | null = null;
  private animateJoin(): void {
    if (this.joinTimer) clearInterval(this.joinTimer);
    this.joinStart = Date.now();
    this.layout();
    this.joinTimer = setInterval(() => {
      const done = this.joinStart === null || Date.now() - this.joinStart >= SPLIT_JOIN_MS;
      if (done) { this.joinStart = null; clearInterval(this.joinTimer!); this.joinTimer = null; }
      if (!this.win.isDestroyed()) this.layout();
    }, 16);
  }

  private closeSplit(): void {
    delete this.splits()[this.activeWorkspaceId];
    this.saveSplits();
    this.showActive();
  }

  private swapSplit(): void {
    const s = this.splitOf(this.activeWorkspaceId);
    if (!s) return;
    this.splits()[this.activeWorkspaceId] = { ...s, tabs: [...s.tabs].reverse(), ratio: s.tabs.length === 2 ? 1 - s.ratio : s.ratio };
    this.saveSplits();
    this.layout();
    this.push();
  }

  private setSplitRatio(ratio: number | undefined, rowRatio: number | undefined): void {
    const s = this.splitOf(this.activeWorkspaceId);
    if (!s) return;
    if (ratio !== undefined) s.ratio = clampRatio(ratio);
    if (rowRatio !== undefined) s.rowRatio = clampRatio(rowRatio);
    this.saveSplits();
    this.layout();
    this.push();
  }

  private detachSecondary(tabId: string): void {
    if (!this.secondaryTabIds.includes(tabId)) return;
    const v = this.views.get(tabId);
    if (v && tabId !== this.attachedTabId) this.win.contentView.removeChildView(v);
    this.lastSeen.set(tabId, Date.now());
    this.secondaryTabIds = this.secondaryTabIds.filter((t) => t !== tabId);
  }

  private showActive(): void {
    const tab = this.activeTab();
    const partners = tab ? partnersOf(this.splitOf(tab.workspaceId), tab.id) : [];
    // Trocou para outra parte da tela dividida: a antiga ativa vira uma parte de lado.
    if (this.attachedTabId && this.attachedTabId !== tab?.id && partners.includes(this.attachedTabId)) {
      this.secondaryTabIds.push(this.attachedTabId);
      this.attachedTabId = null;
    }
    for (const id of [...this.secondaryTabIds]) {
      if (partners.includes(id)) continue;
      if (id === tab?.id) this.secondaryTabIds = this.secondaryTabIds.filter((t) => t !== id); // vira a ativa
      else this.detachSecondary(id);
    }
    if (this.attachedTabId && this.attachedTabId !== tab?.id) {
      const old = this.views.get(this.attachedTabId);
      if (old && this.sharedTabs.has(this.attachedTabId)) {
        this.win.contentView.addChildView(old, 0); // compartilhada: continua desenhando, fora da tela
        old.setBounds(this.offscreenBounds());
      } else if (old) {
        this.win.contentView.removeChildView(old);
      }
      this.lastSeen.set(this.attachedTabId, Date.now());
      if (this.findState?.tabId === this.attachedTabId) this.stopFind();
      // Vídeo flutuante automático: saiu de uma aba com vídeo tocando.
      if (old && this.autoPipOn() && this.playing.has(this.attachedTabId) && this.videoTabs.has(this.attachedTabId)
        && !this.pipTabs.has(this.attachedTabId)) void this.togglePip(old.webContents, this.attachedTabId);
      if (this.pageFullscreenTabId === this.attachedTabId) {
        old?.webContents.executeJavaScript('document.fullscreenElement && document.exitFullscreen()', true).catch(() => {});
        this.pageFullscreenTabId = null;
      }
      this.attachedTabId = null;
      this.scheduleHibernation();
    }
    // Nova aba na página inicial: a interface desenha a página; nenhum processo é criado
    // até você abrir um endereço (economiza ~40 MB e deixa o Ctrl+T instantâneo).
    if (tab && isHomeUrl(tab.url) && !this.views.has(tab.id) && !partners.length) {
      this.focusAddress();
      this.push();
      return;
    }
    // As outras partes da tela dividida.
    for (const partner of partners) {
      if (this.secondaryTabIds.includes(partner)) continue;
      const p = this.store.getTab(partner);
      if (p) {
        if (this.minis.has(partner)) this.minis.release(partner);
        this.win.contentView.addChildView(this.ensureView(p));
        this.secondaryTabIds.push(partner);
        this.lastSeen.set(partner, Date.now());
      }
    }
    if (tab) {
      // Aba que estava na mini janela: a página volta para cá (a mini janela fecha).
      if (this.minis.has(tab.id)) this.minis.release(tab.id);
      const view = this.ensureView(tab);
      if (this.attachedTabId !== tab.id) {
        this.win.contentView.addChildView(view);
        this.attachedTabId = tab.id;
        this.unloadBlocked.delete(tab.id); // o usuário viu a aba: pode tentar de novo depois
      }
      this.lastSeen.set(tab.id, Date.now());
      this.layout();
      if (isHomeUrl(tab.url)) this.focusAddress();
      else view.webContents.focus();
    }
    this.push();
  }

  private layout(): void {
    this.layoutPanel();
    if (!this.attachedTabId) return;
    const view = this.views.get(this.attachedTabId);
    if (!view) return;
    // Vídeo (ou outro elemento) em tela cheia: a página cobre a janela inteira, por cima de tudo.
    if (this.pageFullscreenTabId === this.attachedTabId) {
      const [width, height] = this.win.getContentSize();
      this.win.contentView.addChildView(view); // para o topo (acima de painéis)
      for (const id of this.secondaryTabIds) this.views.get(id)?.setVisible(false);
      view.setVisible(true);
      view.setBounds({ x: 0, y: 0, width, height });
      return;
    }
    // A view é nativa e fica POR CIMA do HTML da UI: com um diálogo aberto, escondemos a página.
    const hide = this.overlayOpen && !this.capturing;
    view.setVisible(!hide && this.bounds.width > 0);
    const split = this.splitOf(this.activeWorkspaceId);
    if (split && this.secondaryTabIds.length && split.tabs.includes(this.attachedTabId)) {
      const b = splitBounds(this.bounds, split, this.attachedTabId, this.joinStart === null ? 0 : joinSpread(Date.now() - this.joinStart));
      view.setBounds(b.get(this.attachedTabId)!);
      for (const id of this.secondaryTabIds) {
        const v = this.views.get(id);
        const r = b.get(id);
        if (!v || !r) continue;
        v.setVisible(!hide && this.bounds.width > 0);
        v.setBounds(r);
      }
    } else {
      view.setBounds(this.bounds);
    }
  }

  /** Foco na interface do navegador (para a paleta/diálogos receberem o teclado). */
  private focusUi(): void {
    // O teclado vai de propósito para a interface (uma janela dela vai abrir): as folhas que fecham ao
    // clicar fora fecham antes, senão a da chave o pegaria de volta (ver Sheet.blurred).
    this.siteSheetView?.hide();
    this.vaultSheetView?.hide();
    this.win.webContents.focus();
  }

  private focusAddress(): void {
    this.win.webContents.focus();
    this.emit({ type: 'focus-address' });
  }

  closeTab(tabId: string): void {
    const tab = this.store.getTab(tabId);
    if (!tab) return;
    const tabs = this.store.listTabs(tab.workspaceId);
    const idx = tabs.findIndex((t) => t.id === tabId);

    this.permissions.cancelForTab(tabId);
    this.destroyView(tabId); // grava o histórico antes
    this.lastSeen.delete(tabId);
    this.unloadBlocked.delete(tabId);
    this.pausedTabs.delete(tabId);
    this.blocked.delete(tabId);
    this.pendingSaves.delete(tabId);
    this.usernameSteps.delete(tabId);
    this.pipTabs.delete(tabId);
    this.videoTabs.delete(tabId);
    this.muted.delete(tabId);
    this.dangerCancelled.delete(tabId);
    this.readerAvailable.delete(tabId);
    this.readerActive.delete(tabId);
    if (this.speech.tabId === tabId) this.speech.stop();
    if (this.screenRequest?.requesterTabId === tabId) this.pickScreen(this.screenRequest.info.id, null, false);
    const closed = this.store.getTab(tabId)!;
    if (!isHomeUrl(closed.url)) {
      this.closedTabs.push({ workspaceId: closed.workspaceId, index: idx, url: closed.url, title: closed.title, history: closed.history, groupId: closed.groupId });
      if (this.closedTabs.length > MAX_CLOSED_TABS) this.closedTabs.shift();
    }
    this.store.deleteTab(tabId);
    this.siteCleaner.schedule(tab.workspaceId);
    // Última aba anônima: o espaço Anônimo some e leva logins, cookies e cache (nada de aba nova).
    if (tab.workspaceId === this.incognitoId && this.store.listTabs(tab.workspaceId).length === 0) {
      void this.closeIncognito();
      return;
    }

    const ws = this.store.getWorkspace(tab.workspaceId)!;
    if (ws.activeTabId === tabId) {
      const rest = tabs.filter((t) => t.id !== tabId);
      const next = rest[idx] ?? rest[idx - 1] ?? null;
      this.store.setActiveTab(ws.id, next?.id ?? null);
    }
    this.ensureHasTab(ws.id);
    if (ws.id === this.activeWorkspaceId) this.showActive();
    this.push();
  }

  /** Ctrl+Shift+T: reabre a última aba fechada do workspace ativo, no mesmo lugar. */
  reopenClosedTab(): void {
    const i = this.closedTabs.findLastIndex((c) => c.workspaceId === this.activeWorkspaceId);
    if (i < 0) return;
    const [closed] = this.closedTabs.splice(i, 1);
    const tab = this.store.insertTabAt(
      { id: newId(), workspaceId: closed.workspaceId, url: closed.url, title: closed.title, history: closed.history },
      closed.index,
    );
    const group = closed.groupId && this.store.getGroup(closed.groupId);
    this.reorder(tab.workspaceId, (tabs) => (group ? joinGroupInPlace(tabs, tab.id, group.id) : normalize(tabs)));
    this.store.setActiveTab(tab.workspaceId, tab.id);
    this.showActive();
  }

  activateTab(tabId: string): void {
    const tab = this.store.getTab(tabId);
    if (!tab || tab.workspaceId !== this.activeWorkspaceId) return;
    // Aba de grupo recolhido: expande o grupo para ela aparecer.
    if (tab.groupId && this.store.getGroup(tab.groupId)?.collapsed) this.store.updateGroup(tab.groupId, { collapsed: false });
    this.store.setActiveTab(tab.workspaceId, tabId);
    this.showActive();
  }

  private cycleTab(delta: number): void {
    const ws = this.activeWorkspace();
    const tabs = this.store.listTabs(ws.id);
    const idx = tabs.findIndex((t) => t.id === ws.activeTabId);
    const next = tabs[(idx + delta + tabs.length) % tabs.length];
    if (next) this.activateTab(next.id);
  }

  private withActiveView(fn: (wc: WebContents) => void): void {
    const tab = this.activeTab();
    const view = tab && this.views.get(tab.id);
    if (view && !view.webContents.isDestroyed()) fn(view.webContents);
  }

  navigate(url: string): void {
    const tab = this.activeTab();
    if (!tab) return;
    this.store.updateTab(tab.id, { url });
    const view = this.views.get(tab.id);
    if (view && this.awaitingLoad.has(tab.id)) {
      // Ainda esperando os cookies: a navegação entra no histórico que loadTab vai restaurar.
      // (Carregar agora seria desfeito pela restauração logo depois.)
      this.store.setTabHistory(tab.id, withNavigation(tab.history, url));
    } else if (view) view.webContents.loadURL(url).catch(() => {});
    else {
      // Aba sem página (dormindo, ou página inicial desenhada pela interface): a navegação
      // entra no histórico salvo e a view nasce com ele. Saindo da página inicial, ela fica
      // antes no histórico (o "voltar" leva de volta a ela, como antes).
      const base = !tab.history && isHomeUrl(tab.url) ? { index: 0, entries: [{ url: APOLLO_HOME, title: 'Nova aba' }] } : tab.history;
      this.store.setTabHistory(tab.id, withNavigation(base, url));
      this.showActive();
    }
    this.withActiveView((wc) => wc.focus());
    this.push();
  }

  // ------------------------------------------------------------ ler depois

  /** Botão da barra de endereço: põe a página na lista (ou tira, se já está). */
  toggleReading(): void {
    const tab = this.activeTab();
    if (!tab || !/^https?:/i.test(tab.url)) return;
    const found = this.store.readingByUrl(tab.workspaceId, tab.url);
    if (found) this.removeReading(found.id);
    else {
      this.store.addReading(newId(), tab.workspaceId, tab.url, tab.title || hostOf(tab.url));
      const wc = this.views.get(tab.id)?.webContents;
      this.saveOffline(tab.workspaceId, tab.url, wc && !wc.isDestroyed() && wc.getURL() === tab.url && !this.offlineTabs.has(tab.id) ? wc : null);
    }
    this.push();
  }

  // ------------------------------------------------------------ notas por site

  private toggleNotes(): void {
    if (this.notesOpen) this.notesOpen = false;
    else {
      this.closePanel();
      this.ai.close();
      this.notesOpen = true;
    }
    this.layoutPanel();
    this.push();
  }

  private notesState(ws: string, active: Tab | null): UiState['notes'] {
    const site = active ? siteOf(active.url) : null;
    const note = site ? this.store.getNote(ws, site) : null;
    return {
      open: this.notesOpen,
      width: Number(this.store.getKv('notes.width')) || PANEL_DEFAULT_WIDTH,
      site,
      note,
      hasNote: note !== null,
      others: this.notesOpen ? this.store.listNotes(ws).filter((n) => n.site !== site).slice(0, 200) : [],
    };
  }

  private gesturesOn(): boolean {
    return this.store.getKv('gestures') !== '0';
  }

  private readingOfflineOn(): boolean {
    return this.store.getKv('reading-offline') !== '0';
  }

  /** Guarda a cópia offline do item (da página aberta, se houver; senão carrega escondido). */
  private saveOffline(workspaceId: string, url: string, wc: WebContents | null): void {
    const item = this.store.readingByUrl(workspaceId, url);
    if (!item || !this.readingOfflineOn() || this.store.getWorkspace(workspaceId)?.temporary) return;
    const saving = wc ? this.offline.saveFromPage(item.id, wc) : this.offline.saveFromUrl(item.id, url, this.sessionFor(workspaceId));
    void saving.then((bytes) => {
      if (!this.store.readingById(item.id)) { this.offline.remove(item.id); return; } // tirado da lista enquanto salvava
      if (bytes !== null) { this.store.setReadingOffline(item.id, bytes); this.push(); }
    });
  }

  private removeReading(id: string): void {
    this.store.removeReading(id);
    this.offline.remove(id);
  }

  /** "Abrir a cópia salva": numa aba nova (ou na página inicial), sem tentar a internet. */
  openReadingOffline(itemId: string): void {
    const item = this.store.readingById(itemId);
    if (!item || item.workspaceId !== this.activeWorkspaceId || !item.offlineAt || !this.offline.has(itemId)) return;
    this.store.markReading(itemId, true);
    const current = this.activeTab();
    if (current && isHomeUrl(current.url) && !this.views.has(current.id)) {
      this.store.updateTab(current.id, { url: item.url });
      this.forceOffline.set(current.id, itemId);
      this.showActive();
    } else {
      const tab = this.createTab(item.workspaceId, item.url, { activate: false });
      this.forceOffline.set(tab.id, itemId);
      this.activateTab(tab.id);
    }
    this.push();
  }

  private setReadingOffline(on: boolean): void {
    this.store.setKv('reading-offline', on ? '1' : '0');
    this.push();
  }

  private deleteOfflineCopies(): void {
    this.offline.removeAll();
    this.store.clearReadingOffline();
    this.push();
  }

  /** "Ler depois" no botão direito de um link: entra na lista do workspace da aba. */
  addReading(workspaceId: string, url: string, title: string): void {
    if (!/^https?:/i.test(url) || url.length > 8192) return;
    this.store.addReading(newId(), workspaceId, url, (title.trim() || hostOf(url)).slice(0, 300));
    this.saveOffline(workspaceId, url, null);
    this.push();
  }

  /** Abre pela lista: na aba atual se for a página inicial, senão numa aba nova; marca como lido. */
  openReading(itemId: string): void {
    const ws = this.store.readingWorkspace(itemId);
    const item = ws ? this.store.listReading(ws).find((i) => i.id === itemId) : null;
    if (!ws || !item || ws !== this.activeWorkspaceId) return;
    this.store.markReading(itemId, true);
    const tab = this.activeTab();
    if (tab && isHomeUrl(tab.url)) this.navigate(item.url);
    else this.createTab(ws, item.url, { activate: true });
    this.push();
  }

  private readingItemOfActive(itemId: string): boolean {
    return this.store.readingWorkspace(itemId) === this.activeWorkspaceId;
  }

  // ------------------------------------------------------------ modo escuro forçado

  private darkSites: Set<string> | null = null;
  private darkSet(): Set<string> {
    this.darkSites ??= new Set(this.store.listDarkSites());
    return this.darkSites;
  }

  /** O site da página está com o modo escuro forçado? (o preload pergunta antes de desenhar) */
  isDarkPage(url: string): boolean {
    const site = siteOf(url);
    return Boolean(site && this.darkSet().has(site));
  }

  /** Liga/desliga o modo escuro no site da aba ativa; vale na hora em todas as abas do site. */
  toggleDark(url = this.activeTab()?.url): void {
    const site = siteOf(url);
    if (!site) return;
    const on = !this.darkSet().has(site);
    if (on) this.darkSet().add(site); else this.darkSet().delete(site);
    this.store.setDarkSite(site, on);
    for (const view of [...this.views.values(), ...this.panelViews.values()]) {
      const wc = view.webContents;
      if (!wc.isDestroyed() && siteOf(wc.getURL()) === site) wc.mainFrame.send('apollo:dark', on);
    }
    this.push();
  }

  // ------------------------------------------------------------ tradução local

  /** Idioma detectado da página de cada aba (null = não deu para saber). */
  private readonly pageLang = new Map<string, string | null>();
  private readonly translations = new Map<string, { from: string; to: string; status: TranslateInfo['status']; error: string | null }>();
  private translationEngine: Pick<TranslationEngine, 'translate' | 'stop'> | null = null;

  private translateTo(): string {
    const v = this.store.getKv('translate-to');
    return v && Object.hasOwn(LANGUAGE_NAMES, v) ? v : 'pt';
  }

  private modelsDir(): string { return path.join(app.getPath('userData'), 'translation-models'); }

  private translateModelsMb(): number {
    return Math.round(cachedBytes(this.modelsDir()) / 1e6);
  }

  private engine(): Pick<TranslationEngine, 'translate' | 'stop'> {
    // Testes: tradutor falso ("[pt] texto"), sem baixar modelos.
    if (process.env.APOLLO_TEST_FAKE_TRANSLATE) {
      this.translationEngine ??= { translate: async (_f, to, texts) => texts.map((t) => `[${to}] ${t}`), stop: () => {} };
    }
    this.translationEngine ??= new TranslationEngine({
      // No app empacotado o worker e o .wasm ficam fora do asar (asarUnpack).
      workerDir: path.join(__dirname, 'translate').replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`),
      modelsDir: this.modelsDir(),
      // Pela pilha de rede do Chromium (proxy do sistema, DNS seguro), sem cookies.
      fetchFile: (url) => net.fetch(url, { credentials: 'omit', cache: 'no-store' }),
    });
    return this.translationEngine;
  }

  /** O preload mandou o idioma declarado e uma amostra do texto. */
  onPageLang(wc: WebContents, lang: string, sample: string): void {
    const tabId = this.tabIdOf(wc);
    if (!tabId) return;
    this.pageLang.set(tabId, detectLanguage(sample, lang));
    if (tabId === this.activeTab()?.id) this.push();
  }

  private translateInfo(tab: Tab | null): TranslateInfo | null {
    if (!tab) return null;
    const st = this.translations.get(tab.id);
    const from = st?.from ?? this.pageLang.get(tab.id) ?? null;
    const to = st?.to ?? this.translateTo();
    if (!from) return null;
    const pairs = route(from, to);
    if (!pairs) return null;
    return { from, fromName: LANGUAGE_NAMES[from], to, toName: LANGUAGE_NAMES[to], status: st?.status ?? 'idle',
      downloadMb: Math.ceil(missingBytes(this.modelsDir(), pairs) / 1e6), error: st?.error ?? null };
  }

  /** Traduz a página da aba ativa (o preload junta os textos e pede aos poucos). */
  translatePage(): void {
    const tab = this.activeTab();
    const info = this.translateInfo(tab);
    const wc = tab && this.views.get(tab.id)?.webContents;
    if (!tab || !info || !wc || wc.isDestroyed() || info.status === 'translating' || info.status === 'downloading') return;
    this.translations.set(tab.id, { from: info.from, to: info.to, status: info.downloadMb > 0 ? 'downloading' : 'translating', error: null });
    wc.mainFrame.send('apollo:translate-start');
    this.push();
  }

  restoreTranslation(): void {
    const tab = this.activeTab();
    if (!tab || !this.translations.has(tab.id)) return;
    this.translations.delete(tab.id);
    const wc = this.views.get(tab.id)?.webContents;
    if (wc && !wc.isDestroyed()) wc.mainFrame.send('apollo:translate-restore');
    this.push();
  }

  /** Lote de textos da página para traduzir (só da aba com tradução pedida pelo usuário). */
  async translateTexts(wc: WebContents, texts: string[]): Promise<string[]> {
    const tabId = this.tabIdOf(wc);
    const st = tabId ? this.translations.get(tabId) : undefined;
    if (!tabId || !st) throw new Error('tradução não pedida');
    try {
      const out = await this.engine().translate(st.from, st.to, texts);
      if (st.status === 'downloading') { st.status = 'translating'; this.push(); }
      return out;
    } catch (err) {
      st.status = 'error';
      st.error = /download|HTTP|hash|fetch|net::/i.test((err as Error).message)
        ? 'Não foi possível baixar o modelo de tradução. Confira a internet e tente de novo.'
        : 'A tradução falhou nesta página.';
      this.push();
      throw err;
    }
  }

  /** O preload terminou a primeira passada (ou falhou). */
  onTranslateDone(wc: WebContents, ok: boolean): void {
    const tabId = this.tabIdOf(wc);
    const st = tabId ? this.translations.get(tabId) : undefined;
    if (!st || st.status === 'error') return;
    st.status = ok ? 'translated' : 'error';
    if (!ok) st.error = 'A tradução falhou nesta página.';
    this.push();
  }

  setTranslateTo(lang: string): void {
    this.store.setKv('translate-to', lang);
    this.push();
  }

  /** Apaga os modelos baixados (voltam a ser baixados na próxima tradução). */
  deleteTranslationModels(): void {
    this.translationEngine?.stop();
    fs.rmSync(this.modelsDir(), { recursive: true, force: true });
    this.push();
  }

  // ------------------------------------------------------------ leitura em voz alta (Piper)

  private speechEngine: SpeechEngine | null = null;
  /** Endereço da página sendo lida (navegar para outra para a leitura). */
  private speechUrl: string | null = null;
  readonly speech = new SpeechReader({
    synth: (v, text, rate) => this.ttsEngine().synth(v, text, rate),
    missingBytes: (v) => this.ttsEngine().missingBytes(v),
    stop: () => this.speechEngine?.stop(),
  }, {
    audio: (id, index, a) => this.emit({ type: 'speech-audio', id, index, samples: a.samples, sampleRate: a.sampleRate }),
    changed: () => this.push(),
  });

  private voicesDir(): string { return path.join(app.getPath('userData'), 'voices'); }

  private ttsEngine(): SpeechEngine {
    // Testes: voz falsa (um tom curto por trecho, proporcional ao texto), sem baixar nada.
    if (process.env.APOLLO_TEST_FAKE_TTS) {
      this.speechEngine ??= {
        synth: async (v, text, rate) => ({ samples: new Float32Array(Math.round(v.sampleRate * Math.min(0.6, text.length / 200) / rate)).fill(0.01), sampleRate: v.sampleRate }),
        missingBytes: () => 0,
        stop: () => {},
      };
    }
    this.speechEngine ??= new PiperEngine({
      // No app empacotado o worker e os .wasm ficam fora do asar (asarUnpack).
      workerDir: path.join(__dirname, 'tts').replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`),
      voicesDir: this.voicesDir(),
      // Pela pilha de rede do Chromium (proxy do sistema, DNS seguro), sem cookies.
      fetchFile: (url) => net.fetch(url, { credentials: 'omit', cache: 'no-store' }),
    });
    return this.speechEngine;
  }

  private speechSettings(): { voice: string; rate: number } {
    try {
      const o = JSON.parse(this.store.getKv('speech') ?? '{}') as { voice?: unknown; rate?: unknown };
      const voice = typeof o.voice === 'string' && (o.voice === 'auto' || voiceById(o.voice)) ? o.voice : 'auto';
      const rate = (SPEECH_RATES as readonly unknown[]).includes(o.rate) ? o.rate as number : 1;
      return { voice, rate };
    } catch {
      return { voice: 'auto', rate: 1 };
    }
  }

  /**
   * Lê em voz alta a aba ativa: `text` (trecho escolhido no menu) ou, sem ele, a seleção da
   * página, o artigo (como no modo leitura) ou o texto visível.
   */
  async startSpeech(text: string | null = null): Promise<void> {
    const tab = this.activeTab();
    const wc = tab ? this.views.get(tab.id)?.webContents : undefined;
    if (!tab || !wc || wc.isDestroyed()) return;
    let got: { title: string; text: string; lang: string | null } | null = text ? { title: tab.title, text, lang: null } : null;
    if (!got) {
      got = await wc.executeJavaScriptInIsolatedWorld(Browser.READER_WORLD, [{ code: this.readerCall('globalThis.__apolloReader.text()') }], false)
        .catch(() => null) as typeof got;
    }
    const sentences = got ? splitSentences(got.text) : [];
    if (!got || !sentences.length) return;
    const { voice, rate } = this.speechSettings();
    const lang = detectLanguage(got.text.slice(0, 4000), got.lang ?? this.pageLang.get(tab.id) ?? undefined);
    const v = voice === 'auto' ? voiceFor(lang) : voiceById(voice)!;
    this.speechUrl = wc.getURL();
    this.speech.start({ tabId: tab.id, title: got.title || tab.title, sentences, voice: v, rate });
  }

  private toggleSpeech(): void {
    if (this.speech.snapshot()) this.speech.stop(); else void this.startSpeech();
  }

  private setSpeechSettings(voice: string, rate: number): void {
    this.store.setKv('speech', JSON.stringify({ voice, rate }));
    this.push();
  }

  /** Apaga as vozes baixadas (voltam a ser baixadas na próxima leitura). */
  deleteVoices(): void {
    this.speech.stop();
    this.speechEngine?.stop();
    fs.rmSync(this.voicesDir(), { recursive: true, force: true });
    this.push();
  }

  private showSpeechTab(): void {
    const tabId = this.speech.tabId;
    const tab = tabId ? this.store.getTab(tabId) : null;
    if (!tab) return;
    if (tab.workspaceId !== this.activeWorkspaceId) this.switchWorkspace(tab.workspaceId);
    this.activateTab(tab.id);
  }

  // ------------------------------------------------------------ QR code do endereço

  private qrState: { url: string; svg: string } | null = null;

  async showQr(url = this.activeTab()?.url): Promise<void> {
    if (!url || !/^https?:/i.test(url)) return;
    const svg = await QRCode.toString(url, { type: 'svg', errorCorrectionLevel: 'M', margin: 2, color: { dark: '#000000', light: '#ffffff' } });
    this.qrState = { url, svg };
    this.push();
  }

  // ------------------------------------------------------------ organização (ordem, fixar, grupos)

  /** Aplica uma regra de ordem (tab-order.ts) às abas do workspace e grava. */
  private reorder(workspaceId: string, fn: (tabs: OrderTab[]) => OrderTab[]): void {
    const tabs = this.store.listTabs(workspaceId).map(({ id, pinned, groupId }) => ({ id, pinned, groupId }));
    this.store.applyOrder(workspaceId, fn(tabs));
  }

  private tabInActiveWorkspace(tabId: string): Tab | null {
    const tab = this.store.getTab(tabId);
    return tab && tab.workspaceId === this.activeWorkspaceId ? tab : null;
  }

  private groupInActiveWorkspace(groupId: string) {
    const g = this.store.getGroup(groupId);
    return g && g.workspaceId === this.activeWorkspaceId ? g : null;
  }

  moveTabTo(tabId: string, index: number, groupId?: string | null): void {
    const tab = this.tabInActiveWorkspace(tabId);
    if (!tab) return;
    if (groupId && !this.groupInActiveWorkspace(groupId)) return;
    this.reorder(tab.workspaceId, (tabs) => moveTab(tabs, tabId, index, groupId));
  }

  pinTab(tabId: string, pinned: boolean): void {
    const tab = this.tabInActiveWorkspace(tabId);
    if (tab) this.reorder(tab.workspaceId, (tabs) => setPinned(tabs, tabId, pinned));
  }

  duplicateTab(tabId: string): void {
    const tab = this.tabInActiveWorkspace(tabId);
    if (!tab) return;
    if (this.views.has(tabId)) this.captureHistory(tabId);
    const fresh = this.store.getTab(tabId)!;
    const copy = this.store.insertTab({ id: newId(), workspaceId: tab.workspaceId, url: fresh.url, title: fresh.title, history: fresh.history }, tabId);
    this.reorder(tab.workspaceId, (tabs) => (fresh.groupId ? joinGroupInPlace(tabs, copy.id, fresh.groupId) : normalize(tabs)));
    this.store.setActiveTab(tab.workspaceId, copy.id);
    this.showActive();
  }

  /** Fecha outras abas (ou só as à direita). Fixadas ficam. */
  closeOtherTabs(tabId: string, onlyRight: boolean): void {
    const tab = this.tabInActiveWorkspace(tabId);
    if (!tab) return;
    const tabs = this.store.listTabs(tab.workspaceId);
    const idx = tabs.findIndex((t) => t.id === tabId);
    this.store.setActiveTab(tab.workspaceId, tabId);
    for (const t of tabs.slice(onlyRight ? idx + 1 : 0)) {
      if (t.id !== tabId && !t.pinned) this.closeTab(t.id);
    }
    this.showActive();
  }

  /** "Nova aba no grupo": pedido explícito — expande o grupo se estiver recolhido. */
  newTabInGroup(groupId: string): void {
    const g = this.groupInActiveWorkspace(groupId);
    if (!g) return;
    if (g.collapsed) this.store.updateGroup(groupId, { collapsed: false });
    const last = this.store.listTabs(g.workspaceId).filter((t) => t.groupId === groupId).pop();
    if (last) this.createTab(g.workspaceId, null, { activate: true, afterTabId: last.id });
  }

  createGroup(tabId: string): void {
    const tab = this.tabInActiveWorkspace(tabId);
    if (!tab) return;
    const used = new Set(this.store.listGroups(tab.workspaceId).map((g) => g.color));
    const color = GROUP_COLORS.find((c) => !used.has(c)) ?? GROUP_COLORS[0];
    const group = this.store.createGroup({ id: newId(), workspaceId: tab.workspaceId, name: '', color });
    this.reorder(tab.workspaceId, (tabs) => setGroup(tabs, tabId, group.id));
    this.emit({ type: 'edit-group', groupId: group.id });
  }

  addToGroup(tabId: string, groupId: string | null): void {
    const tab = this.tabInActiveWorkspace(tabId);
    if (!tab || (groupId && !this.groupInActiveWorkspace(groupId))) return;
    this.reorder(tab.workspaceId, (tabs) => setGroup(tabs, tabId, groupId));
  }

  ungroup(groupId: string): void {
    const g = this.groupInActiveWorkspace(groupId);
    if (!g) return;
    this.detachSaved(g); // salvo: fica na barra lateral com as abas de agora
    this.reorder(g.workspaceId, (tabs) => tabs.map((t) => (t.groupId === groupId ? { ...t, groupId: null } : t)));
    this.store.deleteGroup(groupId);
  }

  closeGroup(groupId: string): void {
    const g = this.groupInActiveWorkspace(groupId);
    if (!g) return;
    // Salvo: guarda todas as abas antes de fechar (fechando uma a uma, a cópia iria encolhendo).
    this.detachSaved(g);
    for (const t of this.store.listTabs(g.workspaceId)) if (t.groupId === groupId) this.closeTab(t.id);
  }

  // ------------------------------------------------------------ grupos salvos no workspace

  /** Abas do grupo como ficam guardadas (só páginas de verdade; a página inicial não conta). */
  private savedTabsOf(g: TabGroup): SavedTab[] {
    return this.store.listTabs(g.workspaceId)
      .filter((t) => t.groupId === g.id && /^https?:\/\//i.test(t.url))
      .map((t) => ({ url: t.url, title: t.title || t.url, favicon: t.favicon }));
  }

  /** Salvar (ou deixar de salvar) o grupo no workspace. */
  saveGroup(groupId: string, saved: boolean): void {
    const g = this.groupInActiveWorkspace(groupId);
    if (!g || saved === Boolean(g.savedId)) return;
    if (saved) {
      const id = newId();
      this.store.createSavedGroup({ id, workspaceId: g.workspaceId, name: g.name, color: g.color, tabs: this.savedTabsOf(g) });
      this.store.setGroupSaved(g.id, id);
    } else if (g.savedId) {
      this.store.deleteSavedGroup(g.savedId);
    }
    this.push();
  }

  /** Grava as abas de agora no grupo salvo e solta o grupo aberto dele (vai fechar ou desagrupar). */
  private detachSaved(g: TabGroup): void {
    if (!g.savedId) return;
    const tabs = this.savedTabsOf(g);
    if (tabs.length) this.store.updateSavedGroup(g.savedId, { name: g.name, color: g.color, tabs });
    this.store.setGroupSaved(g.id, null);
  }

  /** Mantém os grupos salvos iguais aos abertos (nome, cor, abas). Roda a cada atualização da tela. */
  private syncSavedGroups(workspaceId: string): void {
    for (const g of this.store.listGroups(workspaceId)) {
      if (!g.savedId) continue;
      const tabs = this.savedTabsOf(g);
      if (!tabs.length) continue; // só a página inicial no grupo: guarda o que tinha
      const json = JSON.stringify([g.name, g.color, tabs]);
      if (this.savedSync.get(g.savedId) === json) continue;
      this.savedSync.set(g.savedId, json);
      this.store.updateSavedGroup(g.savedId, { name: g.name, color: g.color, tabs });
    }
  }
  private readonly savedSync = new Map<string, string>();

  /** Reabre o grupo salvo com todas as abas (no fim da faixa); se já está aberto, só leva até ele. */
  openSavedGroup(savedId: string): void {
    const s = this.store.getSavedGroup(savedId);
    if (!s || s.workspaceId !== this.activeWorkspaceId) return;
    const open = this.store.listGroups(s.workspaceId).find((g) => g.savedId === savedId);
    if (open) {
      const first = this.store.listTabs(s.workspaceId).find((t) => t.groupId === open.id);
      if (first) this.revealTab(first.id);
      return;
    }
    if (!s.tabs.length) return;
    const ids: string[] = [];
    let after: string | null = null;
    for (const t of s.tabs) {
      const tab = this.store.insertTab({ id: newId(), workspaceId: s.workspaceId, url: t.url, title: t.title },
        after ?? this.store.listTabs(s.workspaceId).at(-1)?.id ?? null);
      if (t.favicon) this.store.updateTab(tab.id, { favicon: t.favicon });
      ids.push(tab.id);
      after = tab.id;
    }
    const group = this.store.createGroup({ id: newId(), workspaceId: s.workspaceId, name: s.name, color: s.color, savedId });
    this.reorder(s.workspaceId, (tabs) => ids.reduce((acc, id) => setGroup(acc, id, group.id), tabs));
    this.activateTab(ids[0]);
  }

  forgetSavedGroup(savedId: string): void {
    const s = this.store.getSavedGroup(savedId);
    if (!s || s.workspaceId !== this.activeWorkspaceId) return;
    this.store.deleteSavedGroup(savedId);
    this.savedSync.delete(savedId);
    this.push();
  }

  showSavedGroupMenu(savedId: string, x: number, y: number): void {
    const s = this.store.getSavedGroup(savedId);
    if (!s || s.workspaceId !== this.activeWorkspaceId) return;
    const open = this.store.listGroups(s.workspaceId).some((g) => g.savedId === savedId);
    this.popup([
      { label: open ? 'Ir para o grupo' : `Abrir ${s.tabs.length === 1 ? 'a aba' : `as ${s.tabs.length} abas`}`, click: this.run({ type: 'saved-group:open', savedId }) },
      { type: 'separator' },
      { label: 'Esquecer o grupo', click: this.run({ type: 'saved-group:forget', savedId }) },
    ], x, y);
  }

  collapseGroup(groupId: string, collapsed: boolean): void {
    const g = this.groupInActiveWorkspace(groupId);
    if (!g) return;
    this.store.updateGroup(groupId, { collapsed });
    // Recolheu o grupo da aba ativa: ativa a primeira aba visível fora dele.
    const active = this.activeTab();
    if (collapsed && active?.groupId === groupId) {
      const tabs = this.store.listTabs(g.workspaceId);
      const idx = tabs.findIndex((t) => t.id === active.id);
      const visible = (t: Tab) => t.groupId !== groupId;
      const next = tabs.slice(idx).find(visible) ?? [...tabs.slice(0, idx)].reverse().find(visible);
      if (next) this.activateTab(next.id);
      else this.createTab(g.workspaceId, null, { activate: true, afterTabId: tabs[tabs.length - 1].id });
    }
  }

  // ------------------------------------------------------------ menus de contexto (nativos: ficam acima da página)

  /** Último menu nativo montado (os testes acionam os itens por aqui). */
  lastMenu: MenuItemConstructorOptions[] | null = null;

  /** Sem x/y: onde está o cursor (ex.: aberto pelo menu do botão direito na página). */
  private popup(items: MenuItemConstructorOptions[], x?: number, y?: number): void {
    this.lastMenu = items;
    this.showAppMenu(items, x, y);
  }

  /** Menu aberto no estilo do Apollo (o modelo, o nível à mostra e quem tinha o foco). */
  private appMenu: { model: MenuModel; level: string; at: { x: number; y: number }; focus: WebContents | null } | null = null;

  /**
   * Os menus (botão direito na página, na aba, nas pastas…) no visual do Apollo: o mesmo menu
   * por cima da página das pastas e do "⋯", em vez do menu nativo do sistema.
   * Testes: só com APOLLO_TEST_MENUS (o menu tomaria o foco no meio da automação).
   */
  private showAppMenu(items: MenuItemConstructorOptions[], x?: number, y?: number): void {
    if (process.env.APOLLO_TEST_HOOKS && !process.env.APOLLO_TEST_MENUS) return;
    let at: { x: number; y: number };
    if (x !== undefined && y !== undefined) at = { x: Math.round(x), y: Math.round(y) };
    else {
      const p = screen.getCursorScreenPoint();
      const c = this.win.getContentBounds();
      at = { x: p.x - c.x, y: p.y - c.y };
    }
    const model = buildMenuModel(items, (icon) => {
      const img = icon as Electron.NativeImage;
      return typeof img?.toDataURL === 'function' && !img.isEmpty() ? img.toDataURL() : null;
    });
    if (!model.levels.get('')?.items.length) return;
    this.closeSuggestions();
    this.appMenu = { model, level: '', at, focus: webContents.getFocusedWebContents() ?? null };
    const top = model.levels.get('')!;
    this.popover.show(APP_MENU_ID, at, top.title, top.items);
  }

  /** Clique numa linha do menu: abre o submenu (ou volta) no lugar, ou fecha e faz a ação. */
  private pickAppMenu(itemId: string): void {
    const m = this.appMenu;
    if (!m) return;
    const level = itemId === BACK_ID ? m.model.parents.get(m.level) : m.model.levels.has(itemId) ? itemId : null;
    if (level !== null && level !== undefined) {
      m.level = level;
      const l = m.model.levels.get(level)!;
      this.popover.show(APP_MENU_ID, m.at, l.title, l.items);
      return;
    }
    const action = m.model.actions.get(itemId);
    const row = m.model.levels.get(m.level)?.items.find((it) => it.id === itemId);
    if (!action || row?.disabled) return;
    this.appMenu = null;
    this.popover.hide();
    // O teclado volta para quem o tinha (Copiar/Colar agem na página que estava em foco).
    if (m.focus && !m.focus.isDestroyed()) m.focus.focus();
    action();
  }

  // ------------------------------------------------------------ menu de contexto das páginas

  /** Último menu montado (para testes: os itens e quem clicou). */
  lastPageMenu: { items: ContextItem[]; run: (label: string) => boolean } | null = null;

  private showPageMenu(wc: Electron.WebContents, params: Electron.ContextMenuParams, workspaceId: string, tabId: string | null): void {
    const items = buildContextMenu(params as unknown as ContextInfo, {
      canGoBack: wc.navigationHistory.canGoBack(),
      canGoForward: wc.navigationHistory.canGoForward(),
      vaultUnlocked: this.vaultInfo.status === 'unlocked' && tabId !== null,
      hasWallet: Boolean(this.vaultProvider?.vault()?.cards.length || this.vaultProvider?.vault()?.identities.length),
      darkOn: siteOf(wc.getURL()) ? this.isDarkPage(wc.getURL()) : null,
      hiddenCount: this.hiddenSelectors(wc.getURL()).length,
      tab: tabId !== null && tabId === this.activeTab()?.id,
    });
    const act = (a: ContextAction) => this.runPageAction(wc, params, workspaceId, tabId, a);
    this.lastPageMenu = {
      items,
      run: (label) => {
        const it = items.find((x) => x.type === 'item' && x.label === label);
        if (!it || it.type !== 'item' || it.enabled === false) return false;
        act(it.action);
        return true;
      },
    };
    const at = this.pagePoint(wc, params);
    this.showAppMenu(items.map((it) => it.type === 'separator'
      ? { type: 'separator' as const }
      : { label: it.label, enabled: it.enabled !== false, click: () => act(it.action) }), at?.x, at?.y);
  }

  /**
   * O ponto do clique na página, em coordenadas da janela (a página informa o ponto dentro
   * dela; soma-se onde a view está). Sem isso, a posição global do cursor, que o Wayland não
   * informa: o menu ia para o canto superior esquerdo.
   */
  private pagePoint(wc: WebContents, p: { x: number; y: number }): { x: number; y: number } | null {
    const view = this.win.contentView.children.find((v): v is WebContentsView => v instanceof WebContentsView && v.webContents === wc);
    if (!view) return null;
    const b = view.getBounds();
    return { x: b.x + p.x, y: b.y + p.y };
  }

  private runPageAction(wc: Electron.WebContents, params: Electron.ContextMenuParams, workspaceId: string,
    tabId: string | null, a: ContextAction): void {
    if (wc.isDestroyed()) return;
    const newTab = (url: string, activate: boolean) => {
      if (!this.store.getWorkspace(workspaceId)) return;
      this.createTab(workspaceId, url, { activate, afterTabId: tabId });
    };
    switch (a.kind) {
      case 'open-link': newTab(a.url, !a.background); break;
      case 'open-incognito': this.openIncognito(a.url); break;
      case 'search': newTab(a.url, true); break;
      case 'copy-text': clipboard.writeText(a.text); break;
      case 'copy-image': wc.copyImageAt(params.x, params.y); break;
      case 'save-url': this.downloads.saveAs(wc, a.url); break;
      case 'replace-misspelling': wc.replaceMisspelling(a.word); break;
      case 'add-to-dictionary': wc.session.addWordToSpellCheckerDictionary(a.word); break;
      case 'edit': wc[a.op](); break;
      case 'nav':
        if (a.op === 'reload') wc.reload();
        else if (a.op === 'back' && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
        else if (a.op === 'forward' && wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
        break;
      case 'view-source': newTab(`view-source:${wc.getURL()}`, true); break;
      case 'print': this.print(wc); break;
      case 'pip': void this.togglePip(wc, tabId); break;
      case 'inspect': wc.inspectElement(params.x, params.y); break;
      case 'vault': if (a.op === 'autofill') this.autofill(); else if (a.op === 'wallet') this.showWalletMenu(this.pagePoint(wc, params)); else this.generate(true); break;
      case 'read-later': if (this.store.getWorkspace(workspaceId)) this.addReading(workspaceId, a.url, a.title); break;
      case 'dark': this.toggleDark(wc.getURL()); break;
      case 'qr': void this.showQr(wc.getURL()); break;
      case 'ai-page': void this.ai.attachPage(); break;
      case 'ai-selection': this.ai.attachSelection(a.text, wc.getURL()); break;
      case 'capture': void this.ai.startCapture(); break;
      case 'speak': void this.startSpeech(a.text); break;
      case 'pick-element': wc.send('apollo:pick-element', { x: params.x, y: params.y }); break;
      case 'preview': this.openPreview(a.url, workspaceId); break;
      case 'unhide-elements': this.unhideElements(wc); break;
    }
  }

  private run(cmd: UiCommand): () => void {
    return () => this.handleCommand(cmd);
  }

  showTabMenu(tabId: string, x: number, y: number): void {
    const tab = this.tabInActiveWorkspace(tabId);
    if (!tab) return;
    const groups = this.store.listGroups(tab.workspaceId).filter((g) => g.id !== tab.groupId);
    const tabs = this.store.listTabs(tab.workspaceId);
    const isLast = tabs[tabs.length - 1]?.id === tabId;
    this.popup([
      { label: 'Nova aba à direita', click: () => { this.createTab(tab.workspaceId, null, { activate: true, afterTabId: tabId }); } },
      { type: 'separator' },
      { label: 'Recarregar', click: () => { this.views.get(tabId)?.webContents.reload(); } },
      { label: 'Duplicar', click: this.run({ type: 'tab:duplicate', tabId }) },
      { label: tab.pinned ? 'Desafixar' : 'Fixar', click: this.run({ type: 'tab:pin', tabId, pinned: !tab.pinned }) },
      { label: 'Manter sempre ativa (não hibernar)', type: 'checkbox', checked: tab.keepAwake,
        click: this.run({ type: 'tab:keep-awake', tabId, keepAwake: !tab.keepAwake }) },
      { label: 'Hibernar agora', enabled: this.views.has(tabId) && tabId !== this.attachedTabId,
        click: this.run({ type: 'tab:hibernate', tabId }) },
      { label: 'Hibernar outras abas', click: this.run({ type: 'tab:hibernate-others', tabId }) },
      ...(/^https?:/i.test(tab.url) ? [{ label: 'Instalar o site como aplicativo', click: this.run({ type: 'app:install', tabId }) }] : []),
      ...(!isHomeUrl(tab.url) && !this.minis.has(tabId) ? [{ label: 'Abrir em mini janela (sempre por cima)', click: this.run({ type: 'tab:mini', tabId }) }] : []),
      { label: this.muted.has(tabId) ? 'Reativar o som da aba' : 'Silenciar a aba', click: this.run({ type: 'tab:mute', tabId, muted: !this.muted.has(tabId) }) },
      { label: 'Fechar abas duplicadas', enabled: duplicateTabIds(tabs, this.activeTab()?.id ?? null).length > 0,
        click: this.run({ type: 'tabs:close-duplicates' }) },
      { type: 'separator' },
      ...(() => {
        const split = this.splitOf(tab.workspaceId);
        if (split && split.tabs.includes(tabId)) {
          return [
            { label: split.tabs.length === 2 ? 'Trocar os lados' : 'Inverter a ordem', click: this.run({ type: 'split:swap' }) },
            ...(split.tabs.length >= 3 ? [split.layout === 'grid'
              ? { label: 'Organizar em colunas', click: this.run({ type: 'split:layout', layout: 'columns' }) }
              : { label: 'Organizar em grade', click: this.run({ type: 'split:layout', layout: 'grid' }) }] : []),
            { label: 'Tirar da tela dividida', click: this.run({ type: 'split:remove', tabId }) },
            { label: 'Sair da tela dividida', click: this.run({ type: 'split:close' }) },
          ];
        }
        const active = this.activeTab();
        if (active && inSplit(split, active.id)) {
          return [{ label: 'Adicionar à tela dividida', enabled: split!.tabs.length < SPLIT_MAX, click: this.run({ type: 'split:open', tabId }) }];
        }
        return [{ label: 'Dividir a tela com a aba atual', enabled: Boolean(active && active.id !== tabId),
          click: this.run({ type: 'split:open', tabId }) }];
      })(),
      { type: 'separator' },
      { label: 'Adicionar a um novo grupo', click: this.run({ type: 'group:create', tabId }) },
      ...(groups.length ? [{ label: 'Mover para o grupo', submenu: groups.map((g) => ({
        label: g.name || 'Grupo sem nome', click: this.run({ type: 'group:add', tabId, groupId: g.id }),
      })) }] : []),
      ...(tab.groupId ? [{ label: 'Remover do grupo', click: this.run({ type: 'group:add', tabId, groupId: null }) }] : []),
      { type: 'separator' },
      { label: 'Fechar', accelerator: 'CmdOrCtrl+W', click: this.run({ type: 'tab:close', tabId }) },
      { label: 'Fechar outras abas', enabled: tabs.length > 1, click: this.run({ type: 'tab:close-others', tabId }) },
      { label: 'Fechar abas à direita', enabled: !isLast, click: this.run({ type: 'tab:close-right', tabId }) },
      { type: 'separator' },
      { label: 'Reabrir aba fechada', accelerator: 'CmdOrCtrl+Shift+T',
        enabled: this.closedTabs.some((c) => c.workspaceId === tab.workspaceId), click: this.run({ type: 'tab:reopen' }) },
    ], x, y);
  }

  showGroupMenu(groupId: string, x: number, y: number): void {
    const g = this.groupInActiveWorkspace(groupId);
    if (!g) return;
    this.popup([
      { label: 'Renomear / mudar cor…', click: () => this.emit({ type: 'edit-group', groupId }) },
      { label: g.collapsed ? 'Expandir' : 'Recolher', click: this.run({ type: 'group:collapse', groupId, collapsed: !g.collapsed }) },
      { label: 'Nova aba no grupo', click: () => {
        this.handleCommand({ type: 'group:new-tab', groupId });
      } },
      { type: 'separator' },
      { label: 'Salvar no workspace', type: 'checkbox', checked: Boolean(g.savedId), click: this.run({ type: 'group:save', groupId, saved: !g.savedId }) },
      { type: 'separator' },
      { label: 'Desagrupar', click: this.run({ type: 'group:ungroup', groupId }) },
      { label: 'Fechar grupo', click: this.run({ type: 'group:close', groupId }) },
    ], x, y);
  }

  // ------------------------------------------------------------ workspaces

  switchWorkspace(workspaceId: string): void {
    if (!this.store.getWorkspace(workspaceId) || workspaceId === this.activeWorkspaceId) return;
    this.scheduleHibernation();
    this.activeWorkspaceId = workspaceId;
    // O Anônimo não fica gravado: ao reabrir o Apollo, volta o workspace de antes.
    if (workspaceId !== this.incognitoId) this.store.setKv('activeWorkspaceId', workspaceId);
    this.ensureHasTab(workspaceId);
    this.showActive();
    this.ai.layout(); // o assistente do painel de IA mostra o site com os logins do workspace novo
  }

  createWorkspace(name: string, color: string, home: string, hibernateAfterMin?: number, temporary?: boolean, hiddenHibernateMin?: number | null, icon?: string | null): void {
    const ws = this.store.createWorkspace({ id: newId(), name, color, home: home || APOLLO_HOME, hibernateAfterMin, hiddenHibernateMin, temporary });
    if (icon) this.store.setWorkspaceIcon(ws.id, icon);
    this.ensureHasTab(ws.id);
    this.switchWorkspace(ws.id);
  }

  /**
   * Aba anônima: no espaço Anônimo, um workspace temporário (sessão só na memória, fora do
   * histórico, da sincronização e das sugestões). Todas as abas anônimas dividem a sessão,
   * como no Chrome; criado na primeira, apagado ao fechar a última.
   */
  openIncognito(url: string | null): void {
    let id = this.incognitoId && this.store.getWorkspace(this.incognitoId) ? this.incognitoId : null;
    if (!id) {
      const ws = this.store.createWorkspace({ id: newId(), name: 'Anônimo', color: INCOGNITO_COLOR, home: APOLLO_HOME, temporary: true });
      this.store.setWorkspaceIcon(ws.id, INCOGNITO_ICON);
      id = this.incognitoId = ws.id;
    }
    if (this.activeWorkspaceId !== id) this.incognitoFrom = this.activeWorkspaceId;
    this.createTab(id, url, { activate: true, atEnd: true });
    this.switchWorkspace(id);
  }

  /** Fecha o espaço Anônimo: volta para o workspace de onde se veio e apaga a sessão. */
  private async closeIncognito(): Promise<void> {
    const id = this.incognitoId;
    if (!id) return;
    this.incognitoId = null;
    const back = this.incognitoFrom && this.store.getWorkspace(this.incognitoFrom) ? this.incognitoFrom : null;
    this.incognitoFrom = null;
    if (back && this.activeWorkspaceId === id) this.switchWorkspace(back);
    await this.deleteWorkspace(id);
  }

  updateWorkspace(workspaceId: string, name: string, color: string, home: string, hibernateAfterMin?: number, hiddenHibernateMin?: number | null, icon?: string | null): void {
    this.store.updateWorkspace(workspaceId, { name, color, home: home || APOLLO_HOME, hibernateAfterMin, hiddenHibernateMin });
    if (icon !== undefined) this.store.setWorkspaceIcon(workspaceId, icon);
    this.push();
  }

  async deleteWorkspace(workspaceId: string): Promise<void> {
    const all = this.store.listWorkspaces();
    if (all.length <= 1 || !all.some((w) => w.id === workspaceId)) return;
    if (workspaceId === this.incognitoId) this.incognitoId = null; // excluído pela janela de editar

    for (const tab of this.store.listTabs(workspaceId)) {
      this.permissions.cancelForTab(tab.id);
      this.destroyView(tab.id);
      if (this.speech.tabId === tab.id) this.speech.stop();
    }
    this.closedTabs = this.closedTabs.filter((c) => c.workspaceId !== workspaceId);
    if (workspaceId === this.activeWorkspaceId) {
      this.switchWorkspace(all.find((w) => w.id !== workspaceId)!.id);
    }
    for (const p of this.store.listPanels()) if (p.workspaceId === workspaceId) this.destroyPanelView(p.id);
    this.ai.forgetWorkspace(workspaceId);
    // A partição depende do workspace (temporário ou não): calcular ANTES de apagá-lo.
    const partition = this.partitionOf(workspaceId);
    this.store.deleteWorkspace(workspaceId); // abas, grupos e permissões vão junto (cascade)
    this.sessionsReady.delete(workspaceId);

    // Apaga logins, cookies, cache e storage do workspace.
    const ses = session.fromPartition(partition);
    await ses.clearStorageData();
    await ses.clearCache();
    this.push();
  }

  // ------------------------------------------------------------ atalhos e comandos

  /** Liga ou desliga o som da aba (lembrado se ela hibernar e acordar). */
  private muteTab(tabId: string, muted: boolean): void {
    if (muted) this.muted.add(tabId); else this.muted.delete(tabId);
    const wc = this.views.get(tabId)?.webContents;
    if (wc && !wc.isDestroyed()) wc.setAudioMuted(muted);
    this.push();
  }

  /** Fecha as cópias da mesma página no workspace atual (fica a ativa, a fixada ou a primeira). */
  private closeDuplicateTabs(): void {
    const ids = duplicateTabIds(this.store.listTabs(this.activeWorkspaceId), this.activeTab()?.id ?? null);
    for (const id of ids) this.closeTab(id);
  }

  runShortcut(action: ShortcutAction): void {
    switch (action) {
      case 'mute-tab': { const t = this.activeTab(); if (t) this.muteTab(t.id, !this.muted.has(t.id)); break; }
      case 'new-tab': this.createTab(this.activeWorkspaceId, null, { activate: true }); break;
      case 'incognito-tab': this.openIncognito(null); break;
      case 'reopen-tab': this.reopenClosedTab(); break;
      case 'close-tab': { const t = this.activeTab(); if (t) this.closeTab(t.id); break; }
      case 'focus-address': this.focusAddress(); break;
      case 'reload': {
        // Na cópia offline, recarregar tenta o site de novo (não a cópia).
        const tab = this.activeTab();
        if (tab && this.offlineTabs.has(tab.id)) this.withActiveView((wc) => void wc.loadURL(tab.url).catch(() => {}));
        else this.withActiveView((wc) => wc.reload());
        break;
      }
      case 'back': this.withActiveView((wc) => wc.navigationHistory.canGoBack() && wc.navigationHistory.goBack()); break;
      case 'forward': this.withActiveView((wc) => wc.navigationHistory.canGoForward() && wc.navigationHistory.goForward()); break;
      case 'next-tab': this.cycleTab(1); break;
      case 'prev-tab': this.cycleTab(-1); break;
      case 'memory-monitor': this.toggleMemoryMonitor(!this.memoryTimer); break;
      case 'autofill': this.autofill(); break;
      case 'palette': this.focusUi(); this.emit({ type: 'open-palette' }); break;
      case 'find': this.focusUi(); this.emit({ type: 'open-find' }); break;
      case 'bookmark-bar': this.store.setKv('bookmark-bar', this.bookmarkBarOn() ? '0' : '1'); this.push(); break;
      case 'history': this.focusUi(); this.emit({ type: 'open-history' }); break;
      case 'zoom-in': this.zoomActive('in'); break;
      case 'reader': void this.toggleReader(); break;
      case 'capture': void this.ai.startCapture(); break;
      case 'speech': this.toggleSpeech(); break;
      case 'print': this.withActiveWc((wc) => this.print(wc)); break;
      case 'fullscreen': this.toggleFullscreen(); break;
      case 'devtools': this.withActiveWc((wc) => this.toggleDevTools(wc)); break;
      case 'zoom-out': this.zoomActive('out'); break;
      case 'zoom-reset': this.zoomActive('reset'); break;
      case 'find-next':
      case 'find-prev':
        if (this.findState?.text) this.find(this.findState.text, action === 'find-next', true);
        else { this.focusUi(); this.emit({ type: 'open-find' }); }
        break;
      case 'bookmark': {
        const b = this.addBookmark();
        if (b) { this.focusUi(); this.emit({ type: 'edit-bookmark', bookmarkId: b.id }); }
        break;
      }
      default: {
        const ws = this.store.listWorkspaces()[Number(action.split('-')[1]) - 1];
        if (ws) this.switchWorkspace(ws.id);
      }
    }
  }

  handleCommand(cmd: UiCommand): void {
    // Qualquer ação numa aba (silenciar, recarregar, ler, traduzir…) precisa da página rodando.
    if ('tabId' in cmd && typeof cmd.tabId === 'string') this.thaw(cmd.tabId);
    if (cmd.type.startsWith('ai:') || cmd.type.startsWith('capture:') || cmd.type === 'settings:ai-assistants') {
      void this.ai.handleUiCommand(cmd).catch((err) => console.error(`[apollo] ${cmd.type} falhou:`, err));
      return;
    }
    switch (cmd.type) {
      case 'tab:new': this.createTab(this.activeWorkspaceId, cmd.url ?? null, { activate: true, atEnd: cmd.end }); break;
      case 'incognito:new': this.openIncognito(cmd.url ?? null); break;
      case 'tab:reopen': this.reopenClosedTab(); break;
      case 'tab:close': this.closeTab(cmd.tabId); break;
      case 'tab:activate': this.activateTab(cmd.tabId); break;
      case 'tab:navigate': this.navigate(cmd.url); break;
      case 'tab:back': this.runShortcut('back'); break;
      case 'tab:forward': this.runShortcut('forward'); break;
      case 'tab:reload': this.runShortcut('reload'); break;
      case 'tab:focus': this.withActiveView((wc) => wc.focus()); break;
      case 'tab:move': this.moveTabTo(cmd.tabId, cmd.index, cmd.groupId); break;
      case 'tab:pin': this.pinTab(cmd.tabId, cmd.pinned); break;
      case 'tab:keep-awake': if (this.tabInActiveWorkspace(cmd.tabId)) this.store.setKeepAwake(cmd.tabId, cmd.keepAwake); break;
      case 'tab:duplicate': this.duplicateTab(cmd.tabId); break;
      // O monitor de memória lista abas de todos os workspaces.
      case 'tab:hibernate': if (this.store.getTab(cmd.tabId)) this.hibernateTab(cmd.tabId, true); break;
      case 'tab:reveal': this.revealTab(cmd.tabId); break;
      case 'memory:toggle': this.toggleMemoryMonitor(cmd.open); break;
      case 'privacy:set': this.setPrivacy(cmd.scope, cmd.feature, cmd.enabled, cmd.workspaceId); break;
      case 'privacy:pause-tab': this.pauseTab(cmd.paused); break;
      case 'privacy:reset-site': this.resetSitePrivacy(); break;
      case 'privacy:menu': this.sheetButton('privacy', () => this.showPrivacyMenu(cmd.x, cmd.y)); break;
      case 'vault:menu': this.sheetButton('vault', () => this.showVaultMenu(cmd.x, cmd.y)); break;
      case 'vault:fill': this.fillLogin(cmd.itemId); break;
      case 'vault:fill-card': this.fillCard(cmd.itemId); break;
      case 'vault:fill-identity': this.fillIdentity(cmd.itemId); break;
      case 'vault:copy': this.copyFromVault(cmd.itemId, cmd.what); break;
      case 'vault:open': this.emit({ type: 'open-vault' }); break;
      case 'vault:autofill': this.autofill(); break;
      case 'palette:toggle': this.paletteOpen = cmd.open; if (!cmd.open) this.paletteQuery = ''; break;
      case 'palette:query': this.paletteQuery = cmd.text; break;
      case 'address:suggest':
        this.addressAt = { x: cmd.x, y: cmd.y, width: cmd.width };
        this.addressSelected = -1;
        this.suggestAddress(cmd.text);
        break;
      case 'address:select': this.addressSelected = cmd.index; this.suggestPopup?.select(cmd.index); return;
      case 'settings:search-suggest': this.store.setKv('search-suggest', cmd.on ? '1' : '0'); break;
      case 'address:close': this.closeSuggestions(); break;
      case 'settings:history': this.store.setKv('history-off', cmd.on ? '0' : '1'); break;
      case 'history:clear': this.store.clearHistory(); break;
      case 'panel:add': this.addPanel(cmd.url, cmd.workspaceId, cmd.mobile); break;
      case 'panel:toggle': this.togglePanel(cmd.panelId); break;
      case 'panel:remove': this.removePanel(cmd.panelId); break;
      case 'panel:set': this.setPanel(cmd.panelId, { width: cmd.width, mobile: cmd.mobile, hibernateMin: cmd.hibernateMin }); break;
      case 'panel:hibernate': this.hibernatePanel(cmd.panelId); break;
      case 'panel:bounds': this.panelBounds = { x: cmd.x, y: cmd.y, width: cmd.width, height: cmd.height }; this.layoutPanel(); break;
      case 'panel:menu': this.showPanelMenu(cmd.panelId, cmd.x, cmd.y); break;
      case 'module:set': this.setModule(cmd.moduleId, cmd.enabled); break;
      case 'settings:spellcheck': this.setSpellcheck(cmd.mode); break;
      case 'screen:pick': this.pickScreen(cmd.requestId, cmd.sourceId, cmd.audio); break;
      case 'vault:fill-totp': this.fillTotp(cmd.itemId); break;
      case 'vault:totp-codes': this.sendTotpCodes(cmd.open === true); break;
      case 'totp:scan': void this.scanAuthenticator(); break;
      case 'totp:setup-answer': void this.answerTotpSetup(cmd.setupId, cmd.target, cmd.secret); break;
      case 'passkey:use': { const t = this.activeTab(); if (t) this.passkeys.useConditional(t.id, cmd.optionId); break; }
      case 'passkey:answer': void this.passkeys.answer(cmd.promptId, cmd.choice, cmd.fallback === true); break;
      case 'zoom:set': this.zoomActive(cmd.dir); break;
      case 'view:fullscreen': this.toggleFullscreen(); break;
      case 'tab:pip': { const t = this.activeTab(); this.withActiveWc((wc) => void this.togglePip(wc, t?.id ?? null)); break; }
      case 'reader:toggle': void this.toggleReader(); break;
      case 'split:open': this.openSplit(cmd.tabId); break;
      case 'split:close': this.closeSplit(); break;
      case 'split:swap': this.swapSplit(); break;
      case 'split:ratio': this.setSplitRatio(cmd.ratio, cmd.rowRatio); break;
      case 'split:remove': this.removeFromSplit(cmd.tabId); break;
      case 'split:layout': this.setSplitLayout(cmd.layout); break;
      case 'reader:style': this.setReaderStyle(cmd.style); break;
      case 'settings:google-compat': this.store.setKv('google-compat', cmd.on ? '1' : '0'); setGoogleCompat(cmd.on); break;
      case 'settings:vault-match': this.store.setKv('vault-match', String(cmd.match)); break;
      case 'settings:auto-pip': this.store.setKv('auto-pip', cmd.on ? '1' : '0'); break;
      case 'settings:pip-on-top':
        this.store.setKv('pip-on-top', cmd.on ? '1' : '0');
        // Já carregado: troca para o modo escolhido (desligar devolve o vídeo ao normal).
        void this.pipKeeper.ensure(cmd.on);
        break;
      case 'tab:print': this.withActiveWc((wc) => this.print(wc)); break;
      case 'tab:devtools': this.withActiveWc((wc) => this.toggleDevTools(wc)); break;
      case 'download:action': this.downloads.action(cmd.downloadId, cmd.action); break;
      case 'download:clear': this.downloads.clear(); break;
      case 'settings:download-ask': this.store.setKv('download-ask', cmd.ask ? '1' : '0'); break;
      case 'settings:download-days': this.store.setKv('download-days', String(cmd.days)); this.downloads.applyKeepDays(); break;
      case 'find:query': this.find(cmd.text, cmd.forward, cmd.findNext); break;
      case 'find:close': this.stopFind(); break;
      case 'bookmark:add': this.addBookmark(); break;
      case 'bookmark:update': this.updateBookmark(cmd.bookmarkId, cmd.title, cmd.url, cmd.parentId); break;
      case 'bookmark:rename': this.store.renameBookmark(cmd.bookmarkId, cmd.title.trim()); break;
      case 'bookmark:add-folder': this.addBookmarkFolder(cmd.title, cmd.parentId); break;
      case 'bookmark:remove': this.store.removeBookmark(cmd.bookmarkId); break;
      case 'bookmark:move': this.store.moveBookmark(cmd.bookmarkId, cmd.parentId, cmd.index); break;
      case 'bookmark:menu': void this.showBookmarkMenu(cmd.folderId, cmd.x, cmd.y, cmd.from); break;
      case 'bookmark:context': this.showBookmarkContext(cmd.bookmarkId, cmd.x, cmd.y); break;
      case 'import:scan': this.scanImportSources(); break;
      case 'import:bookmarks': this.importBookmarks(cmd.sourceId, cmd.workspaceId); break;
      case 'settings:bookmark-bar': this.store.setKv('bookmark-bar', cmd.show ? '1' : '0'); break;
      case 'settings:appearance': this.setAppearance(cmd.appearance); break;
      case 'history:view': this.historyQuery = cmd.open ? cmd.query : null; break;
      case 'history:delete': this.store.deleteVisit(this.activeWorkspaceId, cmd.url); break;
      case 'bookmark:open': this.openBookmark(cmd.bookmarkId, cmd.newTab ?? false); break;
      case 'custom:save':
        this.store.saveCustomization({ id: cmd.id ?? newId(), name: cmd.name.trim(), sites: cmd.sites.trim(), css: cmd.css, js: cmd.js, enabled: cmd.enabled });
        break;
      case 'custom:delete': this.store.deleteCustomization(cmd.id); break;
      case 'vault:save-answer': this.answerSave(cmd.promptId, cmd.action); break;
      case 'vault:generate': this.generate(cmd.fill); break;
      case 'vault:generator': this.store.setKv('vault.generator', JSON.stringify({ length: cmd.length, symbols: cmd.symbols })); break;
      case 'permission:menu': this.sheetButton('permissions', () => this.showPermissionsMenu(cmd.x, cmd.y)); break;
      case 'settings:memory-limit':
        this.store.setKv('memoryLimitMb', String(cmd.mb));
        if (this.memoryReport) this.memoryReport = { ...this.memoryReport, limitMb: cmd.mb };
        break;
      case 'tab:hibernate-others':
        for (const t of this.store.listTabs(this.activeWorkspaceId)) if (t.id !== cmd.tabId) this.hibernateTab(t.id, true);
        break;
      case 'tab:close-others': this.closeOtherTabs(cmd.tabId, false); break;
      case 'tab:mute': if (this.store.getTab(cmd.tabId)) this.muteTab(cmd.tabId, cmd.muted); break;
      case 'tabs:mute-all': {
        const audible = [...this.views].filter(([, v]) => !v.webContents.isDestroyed() && v.webContents.isCurrentlyAudible()).map(([id]) => id);
        for (const id of cmd.muted ? audible : [...this.muted]) this.muteTab(id, cmd.muted);
        break;
      }
      case 'tabs:close-duplicates': this.closeDuplicateTabs(); break;
      case 'video:rate': this.withActiveView((wc) => wc.send('apollo:video-control', { rate: cmd.rate })); break;
      case 'vault:health': void this.checkPasswordHealth(cmd.online); break;
      case 'tab:mini': this.toMiniWindow(cmd.tabId); break;
      case 'app:install': void this.installApp(cmd.tabId); break;
      case 'app:open': this.openApp(cmd.appId); break;
      case 'app:remove': this.removeApp(cmd.appId); break;
      case 'preview:bounds': this.preview.setBounds(cmd); break;
      case 'preview:close': this.preview.close(); break;
      case 'preview:open-tab': {
        const p = this.preview.current;
        const ws = this.preview.workspace;
        this.preview.close();
        if (p && ws && this.store.getWorkspace(ws)) { this.switchWorkspace(ws); this.createTab(ws, p.url, { activate: true }); }
        break;
      }
      case 'page:pick-element': this.withActiveView((wc) => { wc.focus(); wc.send('apollo:pick-element', null); }); break;
      case 'page:unhide-elements': this.withActiveView((wc) => this.unhideElements(wc)); break;
      case 'video:volume': this.withActiveView((wc) => wc.send('apollo:video-control', { gain: cmd.gain })); break;
      case 'tab:close-right': this.closeOtherTabs(cmd.tabId, true); break;
      case 'tab:menu': this.showTabMenu(cmd.tabId, cmd.x, cmd.y); break;
      case 'group:create': this.createGroup(cmd.tabId); break;
      case 'group:add': this.addToGroup(cmd.tabId, cmd.groupId); break;
      case 'group:update':
        if (this.groupInActiveWorkspace(cmd.groupId)) this.store.updateGroup(cmd.groupId, { name: cmd.name.trim(), color: cmd.color });
        break;
      case 'group:collapse': this.collapseGroup(cmd.groupId, cmd.collapsed); break;
      case 'group:ungroup': this.ungroup(cmd.groupId); break;
      case 'group:close': this.closeGroup(cmd.groupId); break;
      case 'group:save': this.saveGroup(cmd.groupId, cmd.saved); break;
      case 'saved-group:open': this.openSavedGroup(cmd.savedId); break;
      case 'saved-group:forget': this.forgetSavedGroup(cmd.savedId); break;
      case 'saved-group:menu': this.showSavedGroupMenu(cmd.savedId, cmd.x, cmd.y); break;
      case 'group:menu': this.showGroupMenu(cmd.groupId, cmd.x, cmd.y); break;
      case 'group:new-tab': this.newTabInGroup(cmd.groupId); break;
      case 'group:move': {
        const g = this.groupInActiveWorkspace(cmd.groupId);
        if (g) { this.reorder(g.workspaceId, (tabs) => moveGroup(tabs, cmd.groupId, cmd.index)); this.push(); }
        break;
      }
      case 'workspace:switch': this.switchWorkspace(cmd.workspaceId); break;
      case 'workspace:create': this.createWorkspace(cmd.name, cmd.color, cmd.home, cmd.hibernateAfterMin, cmd.temporary, cmd.hiddenHibernateMin, cmd.icon); break;
      case 'reading:toggle': this.toggleReading(); break;
      case 'translate:page': this.translatePage(); break;
      case 'translate:restore': this.restoreTranslation(); break;
      case 'translate:delete-models': this.deleteTranslationModels(); break;
      case 'speech:start': void this.startSpeech(); break;
      case 'speech:pause': this.speech.pause(); break;
      case 'speech:resume': this.speech.resume(); break;
      case 'speech:stop': this.speech.stop(); break;
      case 'speech:skip': this.speech.skip(cmd.delta); break;
      case 'speech:rate': this.speech.setRate(cmd.rate); this.setSpeechSettings(this.speechSettings().voice, cmd.rate); break;
      case 'speech:played': this.speech.played(cmd.id, cmd.index); break;
      case 'speech:show-tab': this.showSpeechTab(); break;
      case 'speech:delete-voices': this.deleteVoices(); break;
      case 'settings:speech': this.setSpeechSettings(cmd.voice, cmd.rate); break;
      case 'settings:translate-to': this.setTranslateTo(cmd.lang); break;
      case 'reading:open': this.openReading(cmd.itemId); break;
      case 'reading:remove': if (this.readingItemOfActive(cmd.itemId)) { this.removeReading(cmd.itemId); this.push(); } break;
      case 'reading:open-offline': this.openReadingOffline(cmd.itemId); break;
      case 'reading:delete-offline': this.deleteOfflineCopies(); break;
      case 'settings:reading-offline': this.setReadingOffline(cmd.on); break;
      case 'focus:start': this.startFocus(cmd.minutes); break;
      case 'focus:stop': this.stopFocus(); break;
      case 'focus:allow': this.allowFocusSite(); break;
      case 'focus:menu': this.showFocusMenu(cmd.x, cmd.y); break;
      case 'settings:focus': this.setFocusSettings(cmd.settings); break;
      case 'notes:toggle': this.toggleNotes(); break;
      case 'notes:save': this.store.setNote(this.activeWorkspaceId, cmd.site, cmd.text); this.push(); break;
      case 'notes:width': this.store.setKv('notes.width', String(cmd.width)); this.push(); break;
      case 'notes:open-site': {
        const tab = this.activeTab();
        if (tab && isHomeUrl(tab.url)) this.navigate(`https://${cmd.site}/`);
        else this.createTab(this.activeWorkspaceId, `https://${cmd.site}/`, { activate: true });
        break;
      }
      case 'settings:gestures': this.store.setKv('gestures', cmd.on ? '1' : '0'); this.push(); break;
      case 'reading:mark': if (this.readingItemOfActive(cmd.itemId)) { this.store.markReading(cmd.itemId, cmd.read); this.push(); } break;
      case 'dark:toggle': this.toggleDark(); break;
      case 'qr:show': void this.showQr(); break;
      case 'qr:close': this.qrState = null; this.push(); break;
      case 'workspace:proxy': void this.setWorkspaceProxy(cmd.workspaceId, cmd.proxy, cmd.password); break;
      case 'workspace:proxy-test': void this.testWorkspaceProxy(cmd.workspaceId); break;
      case 'workspace:update': this.updateWorkspace(cmd.workspaceId, cmd.name, cmd.color, cmd.home, cmd.hibernateAfterMin, cmd.hiddenHibernateMin, cmd.icon); break;
      case 'workspace:delete': void this.deleteWorkspace(cmd.workspaceId); break;
      case 'layout:bounds':
        this.bounds = { x: cmd.x, y: cmd.y, width: cmd.width, height: cmd.height };
        this.layout();
        // Regressão: a área da página mudava (janela, painel) e o monitor ficava no lugar antigo até reabrir.
        if (this.memorySheetView?.isOpen) this.memorySheetView.relayout(this.memoryPlace());
        break;
      case 'layout:overlay': void this.setOverlay(cmd.open); break;
      case 'layout:shot-shown': if (cmd.token === this.shotToken) this.shotWait?.(); break;
      case 'popover:show': this.closeSuggestions(); this.popover.show(cmd.menuId, { x: cmd.x, y: cmd.y, side: cmd.side, align: cmd.align }, cmd.title, cmd.items); break;
      case 'popover:hide': if (this.menuPopover) this.popover.hide(); break;
      case 'permission:answer': this.permissions.answer(cmd.promptId, cmd.decision, cmd.remember); break;
      case 'permission:set': this.permissions.set(this.activeWorkspaceId, cmd.origin, cmd.kind, cmd.decision); break;
      case 'update:download':
      case 'update:install':
        break; // tratados pelo updater (index.ts)
    }
    this.push(); // a UI sempre recebe o estado resultante
  }

  // ------------------------------------------------------------ estado para a UI

  private vaultInfo: VaultStatusInfo = {
    status: 'disconnected', email: null, server: null, count: 0, lastSync: null, lockAfterMin: 15, busy: false, error: null, canRemember: false,
  };

  private paletteOpen = false;
  private paletteQuery = '';

  /** Sugestões da barra de endereço (o que foi digitado e a lista mostrada). */
  private addressSuggest: { text: string; items: Suggestion[]; inline: InlineCompletion | null } | null = null;
  /** Última lista mostrada: o clique na lista chega junto com o "fechar" da barra que perdeu o foco. */
  private lastSuggestions: Suggestion[] = [];
  private suggestPopup: AddressPopup | null = null;
  get addressPopup(): AddressPopup {
    return (this.suggestPopup ??= new AddressPopup(this.win));
  }
  /** Menus da UI por cima da página (pastas de favoritos, "⋯"). */
  private menuPopover: Popover | null = null;
  // ------------------------------------------------------------ folhas por cima da página

  private vaultSheetView: Sheet | null = null;
  private memorySheetView: Sheet | null = null;
  private siteSheetView: Sheet | null = null;
  /** Proteção e permissões do site (escudo e engrenagem): uma folha só, fecha ao clicar fora. */
  get siteSheet(): Sheet {
    return (this.siteSheetView ??= new Sheet(this.win, 'site', true, () => {}));
  }
  /** Janela da chave (Bitwarden): fecha ao clicar fora. */
  get vaultSheet(): Sheet {
    return (this.vaultSheetView ??= new Sheet(this.win, 'vault', true, () => {}));
  }
  /** Monitor de memória: flutua no canto inferior direito da página até ser fechado. */
  get memorySheet(): Sheet {
    return (this.memorySheetView ??= new Sheet(this.win, 'memory', false, () => {}));
  }
  /** Qual folha mandou a mensagem (null = nenhuma: a mensagem é ignorada). */
  sheetOf(event: Electron.IpcMainEvent): Sheet | null {
    if (this.vaultSheetView?.isSender(event)) return this.vaultSheetView;
    if (this.memorySheetView?.isSender(event)) return this.memorySheetView;
    if (this.siteSheetView?.isSender(event)) return this.siteSheetView;
    return null;
  }
  /** Clique numa folha; null = Esc / fechar. */
  pickSheet(sheet: Sheet, key: string | null): void {
    if (key === null) {
      if (sheet === this.memorySheetView) this.toggleMemoryMonitor(false);
      else sheet.hide();
      return;
    }
    sheet.pick(key);
  }

  private memoryPlace(): SheetPlace {
    const b = this.bounds;
    return { x: Math.max(b.x, b.x + b.width - 12 - 360), y: b.y + b.height - 12, width: 360, align: 'bottom', maxHeight: Math.max(160, b.height - 24) };
  }

  /**
   * Janela no meio (diálogo, configurações). A página é nativa e fica por cima da UI, então some
   * enquanto a janela está aberta. Antes de sumir, a foto dela vai para a UI, que a mostra no
   * mesmo lugar, desfocada atrás da janela (em vez de um vazio escurecido).
   */
  private async setOverlay(open: boolean): Promise<void> {
    const token = ++this.shotToken;
    this.shotWait?.();
    if (open) {
      this.closeSuggestions(); this.popover.hide(); this.vaultSheetView?.hide(); this.siteSheetView?.hide();
      this.memorySheet.setHidden(true);
      if (!this.capturing && !this.overlayOpen) {
        const shots = await this.shootPages();
        if (token !== this.shotToken) return; // fechou (ou abriu outra) enquanto fotografava
        if (shots.length) {
          // Espera a UI pintar a foto (com limite: sem resposta, segue igual).
          await new Promise<void>((resolve) => {
            const timer = setTimeout(() => resolve(), 400);
            this.shotWait = () => { clearTimeout(timer); this.shotWait = null; resolve(); };
            this.emit({ type: 'page-shot', token, shots });
          });
          if (token !== this.shotToken) return;
        }
      }
    }
    this.overlayOpen = open;
    this.layout();
    this.syncMemorySheet();
  }

  /** Fotos das páginas à mostra (abas, painéis), reduzidas: vão ficar desfocadas mesmo. */
  private async shootPages(): Promise<PageShot[]> {
    const views = this.win.contentView.children.filter((v): v is WebContentsView => v instanceof WebContentsView && v.getVisible());
    const shots = await Promise.all(views.map(async (v) => {
      const b = v.getBounds();
      if (b.width < 2 || b.height < 2 || v.webContents.isDestroyed()) return null;
      try {
        const img = await Promise.race([v.webContents.capturePage(), new Promise<null>((r) => setTimeout(() => r(null), 300))]);
        if (!img || img.isEmpty()) return null;
        const small = img.resize({ width: Math.max(1, Math.round(b.width / 2)), quality: 'good' });
        return { url: `data:image/jpeg;base64,${small.toJPEG(70).toString('base64')}`, ...b };
      } catch { return null; }
    }));
    return shots.filter((s): s is PageShot => s !== null);
  }

  private syncMemorySheet(): void {
    const r = this.memoryReport;
    if (!r) { this.memorySheetView?.hide(); return; }
    const wsColor = new Map(this.store.listWorkspaces().map((w) => [w.id, w.color]));
    const { model, commands } = memorySheet(r, wsColor);
    const actions = new Map([...commands].map(([k, c]) => [k, () => this.handleCommand(c)] as const));
    this.memorySheet.setHidden(this.overlayOpen || this.pageFullscreenTabId !== null || this.bounds.width === 0);
    this.memorySheet.show(model, actions, this.memoryPlace(), false);
  }

  get popover(): Popover {
    return (this.menuPopover ??= new Popover(this.win, (menuId) => {
      if (menuId === APP_MENU_ID) { this.appMenu = null; return; }
      this.emit({ type: 'popover-pick', menuId, itemId: null, action: 'open', newTab: false });
    }));
  }
  /** Clique num menu por cima da página: a UI decide o que fazer. */
  pickPopover(pick: { itemId: string; action: 'open' | 'toggle'; newTab: boolean } | null): void {
    const menuId = this.popover.openMenu;
    if (!menuId) return;
    if (!pick) return this.popover.hide();
    if (menuId === APP_MENU_ID) return this.pickAppMenu(pick.itemId);
    if (pick.action === 'open') {
      this.emit({ type: 'popover-pick', menuId, itemId: pick.itemId, action: 'open', newTab: pick.newTab });
      this.popover.hide();
    } else {
      this.emit({ type: 'popover-pick', menuId, itemId: pick.itemId, action: 'toggle', newTab: false });
    }
  }

  private addressAt = { x: 0, y: 0, width: 0 };
  private addressSelected = -1;
  /** Google, também no `npm start`. Testes: APOLLO_SUGGEST_API vazio (desligado) ou um servidor falso. */
  private readonly searchSuggester = new SearchSuggester(
    process.env.APOLLO_SUGGEST_API !== undefined ? process.env.APOLLO_SUGGEST_API || null : GOOGLE_SUGGEST_API,
    (url, init) => net.fetch(url, init),
  );

  private searchSuggestOn(workspaceId: string): boolean {
    return this.store.getKv('search-suggest') !== '0' && !this.store.getWorkspace(workspaceId)?.temporary;
  }

  private suggestFor(text: string, searches: string[] = []): { text: string; items: Suggestion[]; inline: InlineCompletion | null } {
    const ws = this.activeWorkspace();
    const items = buildSuggestions(text, {
      history: text.trim() ? this.store.searchHistory(ws.id, text, 12) : [],
      bookmarks: this.store.listBookmarks(ws.id).filter((b) => !b.folder),
      tabs: this.store.listTabs(ws.id).filter((t) => t.id !== ws.activeTabId),
      searches,
    });
    return { text, items, inline: inlineCompletion(text, items[0]) };
  }

  private showSuggestions(): void {
    this.lastSuggestions = this.addressSuggest?.items ?? [];
    if (this.overlayOpen || !this.addressSuggest) this.addressPopup.hide();
    else this.addressPopup.show(this.addressAt, this.addressSuggest.items, this.addressSelected);
  }

  /** O local aparece na hora; as pesquisas do buscador entram quando chegam (se o texto ainda for o mesmo). */
  private suggestAddress(text: string): void {
    this.addressSuggest = this.suggestFor(text);
    this.showSuggestions();
    const ws = this.activeWorkspaceId;
    if (!this.searchSuggester.enabled || !this.searchSuggestOn(ws)) return;
    void this.searchSuggester.suggest(text).then((searches) => {
      // Mudou o texto, fechou a barra, trocou de workspace ou já está escolhendo com as setas: deixa como está.
      if (!searches?.length || this.addressSuggest?.text !== text || this.activeWorkspaceId !== ws || this.addressSelected !== -1) return;
      this.addressSuggest = this.suggestFor(text, searches);
      this.showSuggestions();
      this.push();
    });
  }

  /** Clique numa sugestão da lista. */
  pickSuggestion(index: number): void {
    const item = this.lastSuggestions[index];
    this.closeSuggestions();
    if (!item) return;
    if (item.kind === 'tab' && item.tabId) this.revealTab(item.tabId);
    else this.navigate(item.url);
    this.withActiveView((wc) => wc.focus());
    this.push();
  }

  private closeSuggestions(): void {
    this.addressSuggest = null;
    this.addressSelected = -1;
    this.searchSuggester.cancel();
    this.suggestPopup?.hide();
  }

  private historyOn(workspaceId: string): boolean {
    return this.store.getKv('history-off') !== '1' && !this.store.getWorkspace(workspaceId)?.temporary;
  }

  private visit(workspaceId: string, url: string, title: string): void {
    if (/^https?:/i.test(url) && this.historyOn(workspaceId)) this.store.recordVisit(workspaceId, url, title);
  }
  private moduleCache: Record<ModuleId, boolean> | null = null;

  // Painéis laterais
  private readonly panelViews = new Map<string, WebContentsView>();
  private activePanelId: string | null = null;
  /** Quando cada painel foi fechado (para hibernar depois de N min fechado). */
  private readonly panelClosedAt = new Map<string, number>();
  private panelBounds = { x: 0, y: 0, width: 0, height: 0 };
  private vaultProvider: VaultProvider | null = null;
  private passwordHealth: PasswordHealthReport | null = null;

  /** Saúde das senhas: fracas e repetidas aqui; vazadas pelo Have I Been Pwned (k-anonimato). */
  private async checkPasswordHealth(online: boolean): Promise<void> {
    const v = this.vaultProvider?.vault();
    if (!v || this.passwordHealth?.status === 'checking') return;
    const entries: HealthEntry[] = [];
    for (const l of v.logins) {
      const password = v.password(l.id);
      if (!password) continue;
      entries.push({ item: { id: l.id, name: l.name, username: l.username, url: l.uris.find((u) => /^https?:/i.test(u.uri))?.uri ?? null }, password });
    }
    this.passwordHealth = { status: 'checking', checkedAt: Date.now(), total: entries.length, weak: [], reused: [], breached: [], breachCheck: online ? 'done' : 'skipped', progress: online ? { done: 0, total: 0 } : null };
    this.push();
    try {
      this.passwordHealth = await checkPasswords(entries, online, fetch, (done, total) => {
        if (this.passwordHealth?.status === 'checking') { this.passwordHealth.progress = { done, total }; this.push(); }
      });
    } catch {
      this.passwordHealth = { ...this.passwordHealth, status: 'error', progress: null };
    }
    entries.length = 0;
    this.push();
  }
  private clipboardTimer: NodeJS.Timeout | null = null;
  /** Logins enviados aguardando "salvar?" (senha só aqui, em memória, por 5 min). */
  private readonly pendingSaves = new Map<string, PendingSave>();
  /** E-mail da 1ª etapa de logins em duas etapas, por aba. */
  private readonly usernameSteps = new Map<string, { site: string | null; username: string; at: number }>();

  /** Preload da aba: o usuário digitou o usuário numa 1ª etapa (sem senha). */
  onUsernameStep(tabId: string, frameUrl: string, username: string): void {
    this.usernameSteps.set(tabId, { site: siteOf(frameUrl), username, at: Date.now() });
  }

  /** Preload da aba: login enviado. A URL é a do frame (dada pelo main), nunca a da página. */
  onLoginSubmitted(tabId: string, frameUrl: string, username: string | null, password: string): void {
    const status = this.vaultProvider?.status() ?? 'disconnected';
    const site = siteOf(frameUrl);
    if (!this.isModuleOn('vaultSave') || status === 'disconnected' || !site || !/^https?:/.test(frameUrl) || this.neverSaveSites().has(site)) return;
    let user = username;
    const step = this.usernameSteps.get(tabId);
    if (!user && step && step.site === site && Date.now() - step.at < SAVE_PROMPT_TTL_MS) user = step.username;
    const pending: PendingSave = { id: newId(), url: frameUrl, username: user, password, at: Date.now(), decision: undefined };
    if (!this.decide(pending)) return; // já salvo exatamente assim
    this.pendingSaves.set(tabId, pending);
    this.push();
  }

  /** Decide (se o cofre está aberto). false = não há o que oferecer. */
  private decide(p: PendingSave): boolean {
    const v = this.vaultProvider?.vault();
    if (!v) return true; // bloqueado: pergunta depois de desbloquear
    if (p.decision === undefined) p.decision = decideSave(v.logins, (id) => v.password(id), p.url, p.username, p.password, this.vaultMatch());
    return p.decision !== null;
  }

  private neverSaveSites(): Set<string> {
    try { return new Set(JSON.parse(this.store.getKv('vault.neverSave') ?? '[]') as string[]); } catch { return new Set(); }
  }

  private savePrompt(tabId: string | null): UiState['savePrompt'] {
    const p = tabId ? this.pendingSaves.get(tabId) : undefined;
    if (!p || !tabId) return null;
    if (Date.now() - p.at > SAVE_PROMPT_TTL_MS || (this.vaultProvider?.status() ?? 'disconnected') === 'disconnected') {
      this.pendingSaves.delete(tabId);
      return null;
    }
    if (!this.decide(p)) { this.pendingSaves.delete(tabId); return null; }
    const mode = p.decision === undefined ? 'locked' : p.decision!.mode;
    return { id: p.id, site: siteOf(p.url) ?? p.url, username: p.username, mode };
  }

  answerSave(promptId: string, action: 'save' | 'dismiss' | 'never'): void {
    const entry = [...this.pendingSaves].find(([, p]) => p.id === promptId);
    if (!entry) return;
    const [tabId, p] = entry;
    if (action === 'never') {
      const sites = this.neverSaveSites();
      const site = siteOf(p.url);
      if (site) sites.add(site);
      this.store.setKv('vault.neverSave', JSON.stringify([...sites]));
    }
    if (action === 'save') {
      if (!this.decide(p) || p.decision === undefined) return; // ainda bloqueado: barra continua
      const d = p.decision!;
      if (d.mode === 'save') {
        void this.vaultProvider!.saveLogin({ name: itemName(p.url), username: p.username, password: p.password, uri: new URL(p.url).origin, match: this.vaultMatch() === MATCH.Host ? MATCH.Host : null });
      } else {
        void this.vaultProvider!.updatePassword(d.itemId, p.password);
      }
    }
    this.pendingSaves.delete(tabId);
    this.push();
  }

  private generatorOptions(): { length: number; symbols: boolean } {
    try {
      const g = JSON.parse(this.store.getKv('vault.generator') ?? 'null') as { length: number; symbols: boolean } | null;
      if (g && typeof g.length === 'number' && typeof g.symbols === 'boolean') return g;
    } catch { /* padrão */ }
    return { length: DEFAULT_GENERATOR.length, symbols: DEFAULT_GENERATOR.symbols };
  }

  /** Gera uma senha: preenche os campos de senha novos da página ou copia. */
  generate(fill: boolean): void {
    const password = generatePassword({ ...DEFAULT_GENERATOR, ...this.generatorOptions() });
    const tab = this.activeTab();
    const wc = tab && this.views.get(tab.id)?.webContents;
    if (fill && wc && !wc.isDestroyed() && /^https?:/.test(wc.mainFrame.url)) {
      wc.mainFrame.send('apollo:fill-new-password', password);
    }
    this.copySecret(password); // também na área de transferência (some em 30 s), para não perder a senha
  }

  private copySecret(value: string): void {
    void clipboard.writeText(value);
    if (this.clipboardTimer) clearTimeout(this.clipboardTimer);
    this.clipboardTimer = setTimeout(() => {
      void Promise.resolve(clipboard.readText()).then((now) => { if (now === value) clipboard.clear(); });
    }, CLIPBOARD_CLEAR_MS);
    this.clipboardTimer.unref();
  }

  setVaultProvider(p: VaultProvider): void {
    this.vaultProvider = p;
  }

  /** Só HTTPS: endereços trocados para https e os liberados pelo usuário, por aba. */
  readonly httpsUpgrades = new HttpsUpgrades();
  /** Aviso de sites de golpe e vírus (listas carregadas pelo index). */
  readonly safeBrowsing = new SafeBrowsing();
  /** Navegação para site perigoso cancelada pelo pipeline: a aba mostra o aviso no did-fail-load. */
  private readonly dangerCancelled = new Map<string, { url: string; threat: Threat }>();
  /** Abas cuja navegação foi parada porque o site voltou para http (aviso a mostrar). */
  private readonly httpsWarn = new Map<string, string>();

  // ------------------------------------------------------------ modo foco

  private focusSettingsCache: FocusSettings | null = null;
  /** Abas cuja navegação o foco cancelou (did-fail-load mostra o aviso) e as que mostram o aviso. */
  private readonly focusCancelled = new Map<string, string>();
  private readonly focusTabs = new Map<string, string>();
  /** "Liberar por 5 min": site → até quando. */
  private readonly focusAllowed = new Map<string, number>();
  private focusWasActive = false;
  private focusTimer: NodeJS.Timeout | null = null;

  private focusSettings(): FocusSettings {
    return (this.focusSettingsCache ??= parseFocusSettings(this.store.getKv('focus.settings')));
  }

  private focusNow(): FocusStatus {
    const manual = this.store.getKv('focus.until');
    const skip = this.store.getKv('focus.skip');
    return focusStatus(this.focusSettings(), manual === null ? null : manual === 'inf' ? Infinity : Number(manual),
      skip === null ? null : Number(skip), Date.now());
  }

  /** O foco barra esta navegação? (pipeline de rede, só abas) */
  focusBlocks(ctx: RequestContext, url: string): boolean {
    if (!ctx.tabId) return false;
    const st = this.focusNow();
    if (!st.active) return false;
    const s = this.focusSettings();
    if (s.workspaces && !s.workspaces.includes(ctx.workspaceId)) return false;
    const site = blockedSite(s.sites, url);
    return site !== null && !((this.focusAllowed.get(site) ?? 0) > Date.now());
  }

  onDangerBlocked(ctx: RequestContext, url: string, threat: Threat): void {
    if (ctx.tabId) this.dangerCancelled.set(ctx.tabId, { url, threat });
  }

  onFocusBlocked(ctx: RequestContext, url: string): void {
    if (ctx.tabId) this.focusCancelled.set(ctx.tabId, url);
  }

  /** Confere de tempos em tempos se o foco ligou/desligou (horário, fim do tempo). Chamado ao abrir. */
  checkFocus(): void {
    const active = this.focusNow().active;
    if (active && !this.focusWasActive) this.applyFocusToOpenTabs();
    if (active !== this.focusWasActive) { this.focusWasActive = active; this.push(); }
    if (!this.focusTimer) {
      this.focusTimer = setInterval(() => this.checkFocus(), 20_000);
      this.focusTimer.unref();
    }
  }

  /** Foco ligou: abas abertas em sites bloqueados recarregam (e caem no aviso). */
  private applyFocusToOpenTabs(): void {
    for (const [tabId, view] of this.views) {
      const wc = view.webContents;
      const tab = this.store.getTab(tabId);
      if (!tab || wc.isDestroyed() || this.focusTabs.has(tabId)) continue;
      if (this.focusBlocks({ workspaceId: tab.workspaceId, tabId, tabUrl: tab.url }, wc.getURL())) wc.loadURL(wc.getURL()).catch(() => {});
    }
  }

  private startFocus(minutes: number | null): void {
    this.store.setKv('focus.until', minutes === null ? 'inf' : String(Date.now() + minutes * 60_000));
    this.store.deleteKv('focus.skip');
    this.focusAllowed.clear();
    this.checkFocus();
    this.push();
  }

  /** Desligar: o manual acaba; se for pelo horário, só até o fim desta faixa. Abas com aviso voltam ao site. */
  private stopFocus(): void {
    const st = this.focusNow();
    this.store.deleteKv('focus.until');
    if (st.reason === 'schedule' && st.until) this.store.setKv('focus.skip', String(st.until));
    for (const [tabId, url] of this.focusTabs) this.views.get(tabId)?.webContents.loadURL(url).catch(() => {});
    this.checkFocus();
    this.push();
  }

  private allowFocusSite(): void {
    const tab = this.activeTab();
    const url = tab ? this.focusTabs.get(tab.id) : undefined;
    const site = url ? blockedSite(this.focusSettings().sites, url) : null;
    if (!tab || !url || !site) return;
    this.focusAllowed.set(site, Date.now() + FOCUS_ALLOW_MIN * 60_000);
    this.views.get(tab.id)?.webContents.loadURL(url).catch(() => {});
  }

  private setFocusSettings(s: FocusSettings): void {
    this.store.setKv('focus.settings', JSON.stringify(s));
    this.focusSettingsCache = null;
    this.focusWasActive = false; // reaplica (lista nova) se estiver ligado
    this.checkFocus();
    this.push();
  }

  showFocusMenu(x: number, y: number): void {
    const st = this.focusNow();
    const label = (m: number | null) => (m === null ? 'Até desligar' : m < 60 ? `${m} minutos` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} horas`);
    const time = (t: number) => new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    this.popup([
      { label: st.active ? `Modo foco ligado${st.until ? ` até ${time(st.until)}` : ''}` : 'Modo foco: bloquear os sites que distraem', enabled: false },
      { type: 'separator' },
      ...(st.active ? [{ label: st.reason === 'schedule' ? 'Desligar até o fim do horário' : 'Desligar', click: this.run({ type: 'focus:stop' }) }] : []),
      ...FOCUS_DURATIONS.map((m) => ({ label: `${st.active ? 'Ligar de novo' : 'Ligar'}: ${label(m)}`, click: this.run({ type: 'focus:start', minutes: m }) })),
      { type: 'separator' },
      { label: 'Sites e horário…', click: () => this.emit({ type: 'open-settings', section: 'focus' }) },
    ], x, y);
  }

  onHttpsWarn(ctx: RequestContext, httpUrl: string): void {
    if (ctx.tabId) this.httpsWarn.set(ctx.tabId, httpUrl);
  }

  /** Passkeys pelo Bitwarden: pedidos das abas à espera da escolha. */
  readonly passkeys = new PasskeyBroker({
    status: () => this.vaultProvider?.status() ?? 'disconnected',
    vault: () => this.vaultProvider?.vault() ?? null,
    loginsFor: (url) => { const v = this.vaultProvider?.vault(); return v ? loginsFor(v.logins, url, this.vaultMatch()) : []; },
    saveNew: (name, uri, pk) => this.vaultProvider?.savePasskeyNew(name, uri, pk) ?? Promise.resolve(null),
    saveTo: (id, pk) => this.vaultProvider?.savePasskeyTo(id, pk) ?? Promise.resolve(null),
    updateCounter: (id, cred, n) => this.vaultProvider?.updatePasskeyCounter(id, cred, n) ?? Promise.resolve(null),
    onChange: () => this.push(),
    canFallback: process.platform === 'win32',
  });

  /** Pedido de passkey de uma aba (origem do frame principal, conferida por quem chama). */
  passkeyRequest(tabId: string, origin: string, raw: unknown) {
    return this.passkeys.request(tabId, origin, raw);
  }

  /** URL atual REAL do frame principal (não a salva: a página pode ter navegado). */
  private liveUrl(): string | null {
    const tab = this.activeTab();
    const wc = tab && this.views.get(tab.id)?.webContents;
    return wc && !wc.isDestroyed() ? wc.mainFrame.url : null;
  }

  /** Correspondência padrão dos logins sem regra própria: host (subdomínio exato, padrão) ou domínio base. */
  private vaultMatch(): number {
    return this.store.getKv('vault-match') === '0' ? MATCH.Domain : MATCH.Host;
  }

  private vaultSite(url: string | null | undefined): UiState['vaultSite'] {
    const status = this.vaultProvider?.status() ?? 'disconnected';
    if (status === 'disconnected' || !url || !/^https?:/.test(url)) return null;
    const v = this.vaultProvider!.vault();
    return { status: status as 'locked' | 'unlocked', count: v ? loginsFor(v.logins, url, this.vaultMatch()).length : 0 };
  }

  /** Janela da chave: os logins do site (Preencher), cartões, endereços, códigos e gerar senha. */
  showVaultMenu(x: number, y: number): void {
    const url = this.liveUrl() ?? this.activeTab()?.url ?? '';
    const v = this.vaultProvider?.vault();
    const site = siteOf(url) ?? url;
    const status = this.vaultProvider?.status() ?? 'disconnected';
    const matches = v ? loginsFor(v.logins, url, this.vaultMatch()) : [];
    const items = vaultMenu(status, matches, site, this.passkeys.conditionalOptions(this.activeTab()?.id ?? null), v ?? undefined, securePage(url));
    this.lastMenu = this.toTemplate(items); // os mesmos itens, para os testes clicarem direto
    const ids = new Set(matches.map((l) => l.id));
    const info = this.vaultInfo;
    const { model, commands } = vaultSheet({
      status, email: info.email, lastSync: info.lastSync, lockAfterMin: info.lockAfterMin, items,
      others: v ? v.logins.filter((l) => !ids.has(l.id)) : [], now: Date.now(),
    });
    const sheet = this.vaultSheet;
    const actions = new Map([...commands].map(([k, c]) => [k, () => { sheet.hide(); this.handleCommand(c); }] as const));
    const [, height] = this.win.getContentSize();
    sheet.show(model, actions, { x: x - 8, y: y + 6, width: 400, align: 'top', maxHeight: Math.max(200, height - y - 16) }, true);
  }

  /** Botão direito num campo: só os cartões e endereços. */
  private showWalletMenu(at: { x: number; y: number } | null = null): void {
    const v = this.vaultProvider?.vault();
    if (!v) return;
    const items = walletMenu(v, securePage(this.liveUrl() ?? this.activeTab()?.url ?? ''));
    this.popup(this.toTemplate(items.length ? items : [{ kind: 'info', label: 'Nenhum cartão ou endereço no cofre' }]), at?.x, at?.y);
  }

  /** Página ativa (frame principal) para preencher cartão/endereço; o cartão só em página segura. */
  private walletTarget(card: boolean): WebContents | null {
    const tab = this.activeTab();
    const wc = tab && this.views.get(tab.id)?.webContents;
    if (!wc || wc.isDestroyed() || !/^https?:/.test(wc.mainFrame.url)) return null;
    if (card && !securePage(wc.mainFrame.url)) return null;
    return wc;
  }

  fillCard(itemId: string): void {
    const data = this.vaultProvider?.vault()?.card(itemId);
    const wc = this.walletTarget(true);
    if (data && wc) wc.mainFrame.send('apollo:fill-card', data);
  }

  fillIdentity(itemId: string): void {
    const data = this.vaultProvider?.vault()?.identity(itemId);
    const wc = this.walletTarget(false);
    if (data && wc) wc.mainFrame.send('apollo:fill-identity', data);
  }

  /** Preenche só se a página ATUAL ainda casa com o login (e só no frame principal). */
  fillLogin(itemId: string): void {
    const v = this.vaultProvider?.vault();
    const tab = this.activeTab();
    const wc = tab && this.views.get(tab.id)?.webContents;
    if (!v || !wc || wc.isDestroyed()) return;
    const url = wc.mainFrame.url;
    const login = v.logins.find((l) => l.id === itemId);
    if (!login || !login.uris.some((u) => uriMatches(u, url, this.vaultMatch()))) return;
    wc.mainFrame.send('apollo:fill', { username: login.username, password: v.password(itemId) });
    // Próxima tela pede o código (2 etapas): o Apollo lembra qual login foi, e o código já vai
    // para a área de transferência (como o Bitwarden).
    this.lastFilled.set(tab.id, { itemId, at: Date.now() });
    if (login.hasTotp) {
      const code = this.totpCodeOf(itemId);
      if (code) this.copySecret(code);
    }
  }

  /** Login preenchido em cada aba (para preencher o código da etapa seguinte), por 5 min. */
  private readonly lastFilled = new Map<string, { itemId: string; at: number }>();

  private totpCodeOf(itemId: string): string | null {
    const secret = this.vaultProvider?.vault()?.totpSecret(itemId);
    try { return secret ? totp(parseTotp(secret)).code : null; } catch { return null; }
  }

  /** Preenche o código de verificação, se a página da aba ainda casa com o login. */
  fillTotp(itemId: string, tabId = this.activeTab()?.id): boolean {
    const v = this.vaultProvider?.vault();
    const wc = tabId ? this.views.get(tabId)?.webContents : undefined;
    if (!v || !wc || wc.isDestroyed()) return false;
    const login = v.logins.find((l) => l.id === itemId);
    if (!login?.hasTotp || !login.uris.some((u) => uriMatches(u, wc.mainFrame.url, this.vaultMatch()))) return false;
    const code = this.totpCodeOf(itemId);
    if (!code) return false;
    wc.mainFrame.send('apollo:fill-otp', code);
    return true;
  }

  /** O preload viu um campo de código: se a aba acabou de preencher um login com TOTP, preenche. */
  onOtpField(tabId: string): void {
    const last = this.lastFilled.get(tabId);
    if (!last || Date.now() - last.at > 5 * 60_000) return;
    if (this.fillTotp(last.itemId, tabId)) this.lastFilled.delete(tabId);
  }

  /** Lista de códigos (todos os logins com TOTP), para a janela "Códigos de verificação". */
  private sendTotpCodes(open: boolean): void {
    const v = this.vaultProvider?.vault();
    if (!v) { if (open) this.emit({ type: 'open-vault' }); return; }
    const now = Date.now();
    const items: TotpCodeInfo[] = [];
    for (const l of v.logins) {
      if (!l.hasTotp) continue;
      try {
        const params = parseTotp(v.totpSecret(l.id) ?? '');
        const t = totp(params, now);
        items.push({ id: l.id, name: l.name, username: l.username, code: t.code, period: params.period, remaining: t.remaining });
      } catch { /* segredo inválido: fica fora da lista */ }
    }
    items.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }));
    if (open) this.emit({ type: 'open-totp-list' });
    this.emit({ type: 'totp-codes', items });
  }

  // ------------------------------------------------------------ cadastrar o autenticador do site

  private totpSetupState: (TotpSetupInfo & { tabId: string; url: string; secret: string | null }) | null = null;

  /** Lê o QR code de autenticador da página (captura da aba) e abre a janela para salvar. */
  async scanAuthenticator(): Promise<void> {
    const v = this.vaultProvider?.vault();
    if (!v) { this.emit({ type: 'open-vault' }); return; }
    const tab = this.activeTab();
    const wc = tab && this.views.get(tab.id)?.webContents;
    if (!tab || !wc || wc.isDestroyed()) return;
    const url = wc.mainFrame.url;
    if (!/^https?:/.test(url)) return;
    // Só o que está visível na aba. A página pode ainda estar desenhando o QR: tenta algumas vezes.
    let secret: string | null = null;
    for (let attempt = 0; attempt < 3 && !secret; attempt++) {
      if (attempt) await new Promise((r) => setTimeout(r, 400));
      if (wc.isDestroyed()) return;
      try {
        const img = await wc.capturePage();
        const { width, height } = img.getSize();
        if (width && height) secret = otpauthFromImage(bgraToRgba(img.toBitmap()), width, height);
      } catch { secret = null; }
    }
    const found = secret ? describeOtpauth(secret) : null;
    const logins = loginsFor(v.logins, url, this.vaultMatch());
    const last = this.lastFilled.get(tab.id);
    const byAccount = found?.account ? logins.find((l) => (l.username ?? '').toLowerCase() === found.account!.toLowerCase()) : undefined;
    const suggested = (last && logins.some((l) => l.id === last.itemId) ? last.itemId : byAccount?.id ?? logins[0]?.id) ?? 'new';
    this.totpSetupState = {
      id: newId(), tabId: tab.id, url, secret, site: siteOf(url) ?? url, found, suggested, busy: false, error: null,
      targets: [...logins.map((l) => ({ id: l.id, label: l.username ? `${l.name} — ${l.username}` : l.name, hasTotp: l.hasTotp })),
        { id: 'new', label: 'Login novo', hasTotp: false }],
    };
    this.push();
  }

  /** Resposta da janela: salvar no login escolhido (com a chave do QR ou a colada) ou cancelar. */
  async answerTotpSetup(setupId: string, target: string | null, pasted?: string): Promise<void> {
    const st = this.totpSetupState;
    if (!st || st.id !== setupId || st.busy) return;
    if (target === null) { this.totpSetupState = null; this.push(); return; }
    const secret = pasted ? normalizeSecret(pasted) : st.secret;
    if (!secret) { st.error = 'Chave inválida. Cole a chave do autenticador que o site mostra (letras e números) ou leia o QR code.'; this.push(); return; }
    if (!st.targets.some((t) => t.id === target)) return;
    st.busy = true;
    st.error = null;
    this.push();
    const p = this.vaultProvider;
    const account = describeOtpauth(secret).account;
    const ok = target === 'new'
      ? await p?.saveLogin({ name: st.site, username: account, password: '', uri: st.url, totp: secret })
      : await p?.saveTotpTo(target, secret);
    if (this.totpSetupState !== st) return;
    if (!ok) { st.busy = false; st.error = 'Não foi possível salvar no Bitwarden. Tente de novo.'; this.push(); return; }
    this.totpSetupState = null;
    this.push();
    // O site costuma pedir o código atual para confirmar: preenche na hora.
    const saved = this.vaultProvider?.vault()?.logins.find((l) => (target === 'new' ? l.name === st.site && l.hasTotp : l.id === target));
    if (saved) this.fillTotp(saved.id, st.tabId);
  }

  /** Ctrl+Shift+L: preenche o primeiro login do site; cofre bloqueado → abre o diálogo. */
  autofill(): void {
    const status = this.vaultProvider?.status() ?? 'disconnected';
    if (status !== 'unlocked') { this.emit({ type: 'open-vault' }); return; }
    const url = this.liveUrl();
    const first = url ? loginsFor(this.vaultProvider!.vault()!.logins, url, this.vaultMatch())[0] : undefined;
    if (first) this.fillLogin(first.id);
  }

  /** Copia e apaga da área de transferência em 30 s (se ainda for o mesmo conteúdo). */
  copyFromVault(itemId: string, what: 'username' | 'password' | 'totp' | 'card-number' | 'card-code'): void {
    const v = this.vaultProvider?.vault();
    if (what === 'card-number' || what === 'card-code') {
      const card = v?.card(itemId);
      const value = what === 'card-number' ? card?.number?.replace(/\s+/g, '') : card?.code;
      if (value) this.copySecret(value);
      return;
    }
    const login = v?.logins.find((l) => l.id === itemId);
    if (!v || !login) return;
    let value: string | null = null;
    if (what === 'username') value = login.username;
    else if (what === 'password') value = v.password(itemId);
    else {
      const secret = v.totpSecret(itemId);
      try { value = secret ? totp(parseTotp(secret)).code : null; } catch { value = null; }
    }
    if (!value) return;
    if (what === 'username') { void clipboard.writeText(value); return; } // usuário não é segredo
    this.copySecret(value);
  }

  setVault(info: VaultStatusInfo): void {
    this.vaultInfo = info;
    this.push();
  }

  setSettings(patch: Partial<Omit<SettingsInfo, 'privacy' | 'spellcheck' | 'downloadAsk' | 'historyOn' | 'bookmarkBar' | 'downloadKeepDays' | 'autoPip' | 'pipOnTop' | 'vaultMatch' | 'defaultBrowser' | 'googleCompat' | 'sync'>>): void {
    this.settings = { ...this.settings, ...patch };
    this.push();
  }

  /** Navegador padrão do sistema (index atualiza). */
  defaultBrowser: boolean | null = null;

  /** Link vindo de fora (outro app, linha de comando): abre numa aba e traz a janela. */
  openExternalUrl(url: string): void {
    const tab = this.activeTab();
    if (tab && isHomeUrl(tab.url) && !this.views.has(tab.id)) this.navigate(url); // aba vazia: usa ela
    else this.createTab(this.activeWorkspaceId, url, { activate: true });
    if (this.win.isMinimized()) this.win.restore();
    this.win.show();
    this.win.focus();
  }

  /** Verificação de versões (index liga depois de criar o Browser). */
  updateCheck: UpdateCheck | null = null;
  /** Sincronização entre computadores (index liga depois de criar o Browser). */
  syncService: SyncService | null = null;

  /** O que a sincronização precisa fazer no navegador (não só no banco). */
  syncHooks(): ApplyHooks {
    return {
      deleteWorkspace: (id) => { void this.deleteWorkspace(id); },
      removePanel: (id) => this.removePanel(id),
      reloadPanel: (id) => {
        const open = this.activePanelId === id;
        this.destroyPanelView(id);
        if (open) this.openPanel(id);
      },
      done: (prefs) => {
        if (prefs.includes('spellcheck')) this.setSpellcheck(parseSpellcheck(this.store.getKv('spellcheck')));
        this.push();
      },
    };
  }

  setUpdate(status: UpdateStatus | null): void {
    this.update = status;
    this.push();
  }

  /** Primeira exibição, depois que a UI carregou. */
  start(): void {
    this.showActive();
    if (!this.hibernationTimer) {
      this.hibernationTimer = setInterval(() => this.hibernationTick(), hibernationTickMs());
      this.hibernationTimer.unref();
    }
  }

  private emit(event: UiEvent): void {
    // Regressão: "Desbloquear…" pela chave abria o Bitwarden com o teclado ainda na folha da chave
    // (ou na página): o campo da senha mestra tinha o cursor, mas digitar não ia para ele.
    if (event.type === 'open-vault') this.focusUi();
    if (!this.win.isDestroyed()) this.win.webContents.send('ui:event', event);
  }

  push(): void {
    if (this.pushScheduled) return;
    this.pushScheduled = true;
    queueMicrotask(() => {
      this.pushScheduled = false;
      this.syncSavedGroups(this.activeWorkspaceId);
      if (!this.win.isDestroyed()) this.win.webContents.send('ui:state', this.snapshot());
      this.syncMemorySheet();
      const t = this.activeTab();
      const key = t ? `${t.id}|${this.views.has(t.id) ? this.views.get(t.id)!.webContents.getURL() : ''}` : '';
      if (key !== this.aiPageKey) { this.aiPageKey = key; this.ai.activeChanged(); }
    });
  }

  snapshot(): UiState {
    const ws = this.activeWorkspace();
    const tabs: TabInfo[] = this.store.listTabs(ws.id).map((t) => {
      const wc = this.views.get(t.id)?.webContents;
      const alive = wc && !wc.isDestroyed();
      return {
        id: t.id,
        title: t.title,
        url: t.url,
        favicon: t.favicon,
        loading: this.loading.has(t.id),
        canGoBack: alive ? wc.navigationHistory.canGoBack() : false,
        canGoForward: alive ? wc.navigationHistory.canGoForward() : false,
        dormant: !alive && !isHomeUrl(t.url),
        live: Boolean(alive),
        pinned: t.pinned,
        keepAwake: t.keepAwake,
        groupId: t.groupId,
        audible: Boolean(alive && wc.isCurrentlyAudible()),
        mini: this.minis.has(t.id),
        muted: this.muted.has(t.id),
      };
    });
    const active = this.activeTab();
    return {
      workspaces: this.store.listWorkspaces().map(({ id, name, color, home, hibernateAfterMin }) => {
        const w = this.store.getPrivacyLayers(id, null).workspace;
        const full = this.store.getWorkspace(id)!;
        const proxy = this.store.getProxy(id);
        return { id, name, color, home, hibernateAfterMin, hiddenHibernateMin: full.hiddenHibernateMin, privacy: nullable(w), temporary: full.temporary, incognito: id === this.incognitoId, icon: full.icon,
          proxy: proxy ? { ...proxy.settings, hasPassword: Boolean(proxy.secret) } : null };
      }),
      activeWorkspaceId: ws.id,
      tabs,
      groups: this.store.listGroups(ws.id).map(({ id, name, color, collapsed, savedId }) => ({ id, name, color, collapsed, saved: savedId !== null })),
      savedGroups: (() => {
        const open = new Set(this.store.listGroups(ws.id).map((g) => g.savedId));
        return this.store.listSavedGroups(ws.id).map(({ id, name, color, tabs }) => ({ id, name, color, count: tabs.length, open: open.has(id) }));
      })(),
      activeTabId: ws.activeTabId,
      permissionPrompt: this.permissions.promptFor(ws.activeTabId, this.activePanelId),
      sitePermissions: this.permissions.siteInfo(ws.id, active?.url ?? null),
      sitePrivacy: this.sitePrivacy(active),
      update: this.update,
      updateNotice: this.updateCheck?.current() ?? null,
      updateAbout: this.updateCheck?.about() ?? { version: app.getVersion(), latest: null, checking: false, checked: null, failed: false, enabled: false },
      memory: this.memoryReport,
      vault: this.vaultInfo,
      vaultSite: this.vaultSite(active?.url),
      savePrompt: this.savePrompt(ws.activeTabId),
      generator: this.generatorOptions(),
      paletteTabs: this.paletteOpen
        ? this.store.listWorkspaces().flatMap((w) => this.store.listTabs(w.id).map((t) => ({ id: t.id, title: t.title, url: t.url, workspaceId: w.id })))
        : null,
      addressSuggest: this.addressSuggest,
      paletteHistory: this.paletteOpen && this.paletteQuery.trim()
        ? this.store.searchHistory(ws.id, this.paletteQuery).map(({ url, title }) => ({ url, title }))
        : null,
      settings: { ...this.settings, privacy: nullable(this.store.getPrivacyLayers(ws.id, null).global),
        translateTo: this.translateTo(), translateModelsMb: this.translateModelsMb(),
        translateLanguages: Object.entries(LANGUAGE_NAMES).map(([code, name]) => ({ code, name })),
        spellcheck: parseSpellcheck(this.store.getKv('spellcheck')), downloadAsk: this.store.getKv('download-ask') === '1', downloadKeepDays: this.downloadKeepDays(), autoPip: this.autoPipOn(), pipOnTop: this.pipOnTop(), vaultMatch: this.vaultMatch() === MATCH.Domain ? 'domain' : 'host', defaultBrowser: this.defaultBrowser, googleCompat: this.store.getKv('google-compat') !== '0',
        sync: this.syncService?.info() ?? { status: 'off', provider: null, lastSync: null, error: null, remembered: false },
        historyOn: this.store.getKv('history-off') !== '1', searchSuggest: this.store.getKv('search-suggest') !== '0', bookmarkBar: this.bookmarkBarOn(), appearance: this.appearance(),
        ai: this.ai.settingsInfo(this.cipher !== null),
        gestures: this.gesturesOn(),
        focus: this.focusSettings(),
        speech: { ...this.speechSettings(), mb: Math.round(voicesCachedBytes(this.voicesDir()) / 1e6),
          voices: VOICES.map((v) => ({ id: v.id, name: v.name, lang: v.lang, license: v.license, downloaded: voiceMissingBytes(this.voicesDir(), v) === 0 })) },
        readingOffline: { on: this.readingOfflineOn(), mb: Math.round(this.store.readingOfflineBytes() / 1e5) / 10 } },
      panels: this.panelsInfo(),
      activePanelId: this.activePanelId,
      modules: MODULES.map((m) => ({ ...m, enabled: this.isModuleOn(m.id) })),
      customizations: this.store.listCustomizations(),
      screenPicker: this.screenRequest?.info ?? null,
      passkeyPrompt: this.passkeys.promptFor(this.activeTab()?.id ?? null),
      proxyTest: this.proxyTestState,
      // Com o cofre bloqueado, o relatório (nomes e usuários dos logins) some da tela.
      passwordHealth: this.vaultProvider?.status() === 'unlocked' ? this.passwordHealth : null,
      hiddenElements: siteOf(active?.url) ? this.hiddenSelectors(active!.url).length : null,
      preview: this.preview.current,
      webApps: this.apps().map(({ id, name, url, workspaceId }) => ({ id, name, url, workspaceId })),
      readingList: this.store.listReading(ws.id),
      readingSaved: Boolean(active && /^https?:/i.test(active.url) && this.store.readingByUrl(ws.id, active.url)),
      darkSite: (() => { const site = siteOf(active?.url); return site ? { site, on: this.darkSet().has(site) } : null; })(),
      qr: this.qrState,
      translate: this.translateInfo(active),
      totpSetup: this.totpSetupState && this.totpSetupState.tabId === this.activeTab()?.id
        ? (({ tabId: _t, url: _u, secret: _s, ...info }) => info)(this.totpSetupState) : null,
      bookmarks: this.store.listBookmarks(ws.id).map(({ id, title, url, favicon, parentId, folder }) => ({ id, title, url, favicon, parentId, folder })),
      importSources: this.importScanned ? this.importSources.map((x) => ({ id: x.id, label: x.label, count: this.importCounts.get(x.id) ?? 0 })) : null,
      importResult: this.importResult,
      historyView: this.historyQuery === null ? null : {
        query: this.historyQuery,
        entries: this.store.recentHistory(ws.id, this.historyQuery).map(({ url, title, lastVisit }) => ({ url, title, lastVisit })),
        devices: this.historyQuery ? [] : otherDevices(this.store),
      },
      fullscreen: this.pageFullscreenTabId && this.pageFullscreenTabId === ws.activeTabId ? 'page'
        : this.windowFullscreen ? 'window' : null,
      split: this.splitOf(ws.id) ?? null,
      reader: { available: Boolean(active && (this.readerAvailable.has(active.id) || this.readerActive.has(active.id))),
        active: Boolean(active && this.readerActive.has(active.id)), style: this.readerStyle() },
      pip: { available: Boolean(active && (this.videoTabs.has(active.id) || this.pipTabs.has(active.id))), active: Boolean(active && this.pipTabs.has(active.id)) },
      zoom: (() => {
        const wc = active ? this.views.get(active.id)?.webContents : undefined;
        return wc && !wc.isDestroyed() ? zoomPercent(wc.getZoomFactor()) : 100;
      })(),
      downloads: this.downloads.list(),
      find: this.findState && this.findState.tabId === ws.activeTabId
        ? { text: this.findState.text, active: this.findState.active, matches: this.findState.matches } : null,
      activeBookmarkId: active && !isHomeUrl(active.url) ? this.store.findBookmark(ws.id, active.url)?.id ?? null : null,
      ...this.ai.uiState(),
      notes: this.notesState(ws.id, active ?? null),
      focus: (() => {
        const st = this.focusNow();
        const blocked = active ? this.focusTabs.get(active.id) : undefined;
        return { ...st, blockedSite: blocked ? blockedSite(this.focusSettings().sites, blocked) : null };
      })(),
      offlineCopy: active && this.offlineTabs.has(active.id) ? { savedAt: this.offlineTabs.get(active.id)! } : null,
      speech: this.speech.snapshot(),
    };
  }
}
