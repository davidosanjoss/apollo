import { app, BrowserWindow, clipboard, components, ipcMain, Menu, nativeTheme, net, powerMonitor, safeStorage, screen, session, shell } from 'electron';
import { customPalette, parseAppearance, themeSource } from '../shared/appearance';
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { openDatabase } from './db';
import { Store } from './store';
import { Browser } from './browser';
import { PAGE_FIRST, shortcutFor } from './shortcuts';
import { NetworkPipeline, gpcModule, type RequestContext } from './network';
import { Blocker, blockerModule } from './privacy/blocker';
import { parseFeatures } from './privacy/cosmetics';
import { thirdPartyCookiesModule, urlCleaningModule } from './privacy/modules';
import { httpsOnlyModule } from './privacy/https-only';
import { loadThreatLists, safeBrowsingModule, scheduleThreatUpdates } from './privacy/safe-browsing';
import { DEFAULT_TOGGLES } from './privacy/rules';
import { loadEngines, scheduleFilterUpdates } from './privacy/filters';
import { registerApolloScheme, serveApolloScheme, UI_URL } from './protocol';
import { isTrustedSender, parseCommand } from './ipc';
import type { UiCommand } from '../shared/types';
import { loadSettings, applyDns, saveSettings, type Settings } from './settings';
import { canSelfUpdate, setupUpdater } from './updater';
import { RELEASES_API, UpdateCheck } from './update-check';
import { SyncService } from './sync/service';
import { cleanUserAgent, setNativeUserAgent } from './user-agent';
import { isDefaultBrowser, launchCommand, makeDefaultLinux, retargetDesktopEntry, urlFromArgv } from './default-browser';
import { appIdFromArgv, installShortcut } from './web-apps';
import { AUR_DESKTOP_FILE, packageType } from './package-type';
import { clientHintsModule } from './client-hints';
import { runDiagnose } from './diagnose';
import type { SecretBox } from './secret-box';
import { resolveWindowState } from './window-state';
import { macMenuTemplate, OpenUrlQueue, windowFrame } from './mac';
import { BitwardenApi, serverUrls } from './vault/api';
import { VaultService } from './vault/service';
import { parseSpellcheck, spellcheckLanguages } from './spellcheck';

// ------------------------------------------------------------ perfil
// App instalado: ~/.config/apollo. Desenvolvimento (npm start): ~/.config/apollo-dev,
// para o código em desenvolvimento nunca mexer nos logins/sessão do uso real.
if (process.env.APOLLO_USER_DATA) {
  app.setPath('userData', process.env.APOLLO_USER_DATA);
} else if (!app.isPackaged) {
  app.setPath('userData', path.join(app.getPath('appData'), 'apollo-dev'));
}

const diagnoseArg = process.argv.find((a) => a.startsWith('--diagnose='));

// Duas instâncias no mesmo perfil corromperiam sessão e banco: a segunda só foca a primeira.
if (!diagnoseArg && !app.requestSingleInstanceLock()) {
  app.exit(0);
}

// macOS: links abertos por outros apps chegam por aqui (também antes de a janela existir).
const openUrls = new OpenUrlQueue();
app.on('open-url', (event, url) => {
  event.preventDefault();
  openUrls.push(url);
});

// ------------------------------------------------------------ Chromium

// Decodificação de vídeo por hardware (VA-API) no Linux. No Windows já vem ligada (D3D11).
if (process.platform === 'linux') {
  app.commandLine.appendSwitch('enable-features', [
    'AcceleratedVideoDecodeLinuxGL',
    'AcceleratedVideoDecodeLinuxZeroCopyGL',
    // Sem 'AcceleratedVideoEncoder': a codificação H.264 por VA-API (AMD/Mesa) gerava quadros
    // que o outro lado não decodificava, e quem via o compartilhamento de tela do Teams via
    // tudo preto. A decodificação (vídeos, YouTube) continua por hardware.
  ].join(','));
  // Gerenciamento de cor do Wayland (wp_color_manager_v1): compositores como o KWin
  // recusam a função de transferência que o Chromium pede e o log se enche de
  // "Unable to set image transfer function". Sem ele, a janela fica em sRGB (como já
  // estava na prática); só HDR no Wayland deixaria de ser descrito ao compositor.
  app.commandLine.appendSwitch('disable-features', 'WaylandWpColorManagerV1');
}

// Sem "Electron/x" e "apollo/x" no user agent: alguns sites (Microsoft, Google)
// tratam UA de Electron como navegador desconhecido/inseguro.
// (Os metadados — client hints — são aplicados por página: ver user-agent.ts.)
setNativeUserAgent(app.userAgentFallback); // a original, para o login do Google
const cleanUA = cleanUserAgent(app.userAgentFallback);
app.userAgentFallback = cleanUA;

// Erro não tratado no processo principal: o Electron abriria uma caixa de diálogo que
// trava o navegador inteiro. Registra e segue (um módulo com bug não derruba tudo).
process.on('uncaughtException', (err) => console.error('[apollo] erro não tratado:', err));
process.on('unhandledRejection', (err) => console.error('[apollo] promessa rejeitada sem tratamento:', err));

registerApolloScheme();

app.on('session-created', (ses) => {
  ses.setUserAgent(cleanUA);
  serveApolloScheme(ses);
});

// Nenhuma página pode embutir <webview> (só existiria se algo habilitasse webviewTag).
app.on('web-contents-created', (_e, wc) => {
  wc.on('will-attach-webview', (event) => event.preventDefault());
});

// ------------------------------------------------------------ janela

/**
 * Chaveiro do sistema (API assíncrona: a síncrona foi descontinuada pelo Electron).
 * Sem chaveiro de verdade (basic_text no Linux), devolve null: nada sensível é salvo.
 */
async function systemSecretBox(): Promise<SecretBox | null> {
  // Testes de integração isolados do computador (tests/e2e/global-setup.ts): sem tocar no chaveiro.
  if (process.env.APOLLO_TEST_SECRET_BOX) return testSecretBox();
  if (!(await safeStorage.isAsyncEncryptionAvailable())) return null;
  if (process.platform === 'linux' && ['basic_text', 'unknown'].includes(safeStorage.getSelectedStorageBackend())) {
    console.warn('[apollo] sem chaveiro do sistema: cookies de sessão e Bitwarden não serão lembrados entre reinícios');
    return null;
  }
  return {
    encrypt: (s) => safeStorage.encryptStringAsync(s),
    decrypt: async (b) => (await safeStorage.decryptStringAsync(b)).result,
  };
}

/** Só testes: cifra com chave fixa (nada real passa por aqui). */
function testSecretBox(): SecretBox {
  const key = createHash('sha256').update('apollo-testes').digest();
  return {
    encrypt: async (s) => {
      const iv = randomBytes(12);
      const c = createCipheriv('aes-256-gcm', key, iv);
      const body = Buffer.concat([c.update(s, 'utf8'), c.final()]);
      return Buffer.concat([iv, c.getAuthTag(), body]);
    },
    decrypt: async (b) => {
      const d = createDecipheriv('aes-256-gcm', key, b.subarray(0, 12));
      d.setAuthTag(b.subarray(12, 28));
      return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
    },
  };
}

function readWindowState(store: Store) {
  let saved: unknown = null;
  try { saved = JSON.parse(store.getKv('window') ?? 'null'); } catch { /* padrão */ }
  return resolveWindowState(saved, screen.getAllDisplays().map((d) => d.workArea));
}

function createWindow(store: Store, box: SecretBox | null): { win: BrowserWindow; browser: Browser } {
  const state = readWindowState(store);
  // Tema escolhido em Configurações → Aparência, antes da janela (a cor de fundo dela depende disso).
  const look = parseAppearance(store.getKv('appearance'));
  nativeTheme.themeSource = themeSource(look);
  const win = new BrowserWindow({
    // Ícone da janela (X11/Windows; no Wayland vale o da entrada .desktop).
    icon: path.join(app.getAppPath(), 'assets', 'icon.png'),
    ...(state.x !== undefined ? { x: state.x, y: state.y } : {}),
    width: state.width,
    height: state.height,
    minWidth: 700,
    minHeight: 400,
    title: 'Apollo',
    backgroundColor: customPalette(look)?.['--bg'] ?? (nativeTheme.shouldUseDarkColors ? '#1b1c1f' : '#f4f4f2'),
    autoHideMenuBar: true,
    // Sem a barra de título do sistema: minimizar/maximizar/fechar são bolinhas da própria UI
    // na linha das abas, e o espaço livre ao lado das abas arrasta a janela.
    // (O titleBarOverlay do Electron 45 cai no modo sem tela dos testes e não deixa mudar o formato.)
    // No Mac, o semáforo nativo fica sobre a barra lateral (src/main/mac.ts).
    ...windowFrame(process.platform),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // A UI nunca navega para outro lugar nem abre janelas.
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  let browser: Browser | null = null;
  const blocker = new Blocker(loadEngines(app.getPath('userData')));
  scheduleFilterUpdates(app.getPath('userData'), (engines) => blocker.setEngines(engines));
  const togglesFor = (ctx: RequestContext, firstParty: string | null) => browser?.privacyForRequest(ctx, firstParty) ?? DEFAULT_TOGGLES;
  const pipeline = new NetworkPipeline(
    [
      // Modo foco: antes de tudo (o site bloqueado nem chega a ser pedido).
      { name: 'focus', onBeforeRequest: (d, ctx) => {
        if (d.resourceType !== 'mainFrame' || !browser?.focusBlocks(ctx, d.url)) return undefined;
        browser.onFocusBlocked(ctx, d.url);
        return { cancel: true };
      } },
      // Sites de golpe e vírus: aviso no lugar da página (antes de qualquer pedido ao site).
      safeBrowsingModule(() => (browser?.isModuleOn('safeBrowsing') ? browser.safeBrowsing : null), (ctx, url, threat) => browser?.onDangerBlocked(ctx, url, threat)),
      // Primeiro: a limpeza de links e o bloqueio valem para o endereço https.
      httpsOnlyModule((tab, url, any) => browser?.httpsUpgrades.decide(tab, url, any) ?? null, togglesFor, (ctx, url) => browser?.onHttpsWarn(ctx, url), Boolean(process.env.APOLLO_TEST_HTTPS_ANY_PORT)),
      urlCleaningModule(togglesFor),
      blockerModule(blocker, { togglesFor, onBlocked: (ctx, kind) => browser?.onBlocked(ctx, kind) }),
      thirdPartyCookiesModule(togglesFor),
      clientHintsModule(),
      // GPC obedece ao gerenciador de módulos.
      { ...gpcModule, onBeforeSendHeaders: (d, h, c) => { if (browser?.isModuleOn('gpc') !== false) gpcModule.onBeforeSendHeaders!(d, h, c); } },
    ],
    (id) => browser?.tabIdOfWebContentsId(id) ?? null,
    (tabId) => browser?.tabUrlOf(tabId) ?? null,
  );
  browser = new Browser(win, store, pipeline, box);
  const b = browser;
  b.safeBrowsing.setLists(loadThreatLists(app.getPath('userData')));
  scheduleThreatUpdates(app.getPath('userData'), (lists) => b.safeBrowsing.setLists(lists));
  b.checkFocus();
  // Script do KWin (vídeo flutuante por cima) não fica para trás quando o Apollo fecha.
  app.on('will-quit', () => { void b.pipKeeper.unload(); });

  // Fechar a janela do navegador com aplicativos abertos só a esconde (como no Chrome com os
  // apps instalados); a última janela de aplicativo a fechar encerra o Apollo.
  let quitting = false;
  app.on('before-quit', () => { quitting = true; });
  win.on('close', (event) => {
    if (!quitting && b.appWindows.count > 0) {
      event.preventDefault();
      win.hide();
      return;
    }
  });
  // Antes de a janela (e as abas) sumirem: grava histórico e posição.
  win.on('close', () => {
    if (!quitting && b.appWindows.count > 0) return;
    b.minis.closeAll(win);
    b.flushHistory();
    const { x, y, width, height } = win.getNormalBounds();
    store.setKv('window', JSON.stringify({ x, y, width, height, maximized: win.isMaximized() }));
  });

  // Atalhos com foco na própria UI (barra de endereço, sidebar).
  win.webContents.on('before-input-event', (event, input) => {
    const action = shortcutFor(input);
    if (!action) return;
    event.preventDefault();
    b.runShortcut(action);
  });

  // Filtros cosméticos pedidos pelo preload das abas. Só aceita o frame principal de
  // uma aba; a URL vem do próprio frame (não do que a página diz).
  const cosmeticsFor = (event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent, features?: unknown) => {
    const tabId = b.tabIdOf(event.sender);
    const frame = event.senderFrame;
    if (!tabId || !frame || frame !== event.sender.mainFrame) return null;
    if (!b.isModuleOn('cosmetics') || !b.privacyForTab(tabId, frame.url)?.ads) return null;
    const parsed = features === undefined ? undefined : parseFeatures(features);
    if (parsed === null) return null;
    const result = blocker.cosmetics(frame.url, parsed);
    if (result?.styles) void event.sender.insertCSS(result.styles, { cssOrigin: 'user' }).catch(() => {});
    return result;
  };
  ipcMain.on('apollo:cosmetics-start', (event) => {
    try {
      const r = cosmeticsFor(event);
      event.returnValue = r ? { scripts: r.scripts } : null;
    } catch {
      event.returnValue = null; // nunca travar a página
    }
  });
  ipcMain.handle('apollo:cosmetics-dom', (event, features) => { cosmeticsFor(event, features); });

  // Proxy com senha: responde só ao pedido do PRÓPRIO proxy do workspace (nunca a sites).
  app.on('login', (event, webContents, _details, authInfo, callback) => {
    if (!authInfo.isProxy) return; // autenticação de site: o padrão do Chromium (cancela)
    event.preventDefault();
    void b.proxyCredentials(webContents, authInfo.host, authInfo.port)
      .then((c) => (c ? callback(c.username, c.password) : callback()))
      .catch(() => callback());
  });
  // Tradução local: só o frame principal de uma aba; textos com limite (a página é quem manda).
  const fromTabMain = (event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) =>
    event.senderFrame === event.sender.mainFrame && b.isPageWebContents(event.sender);
  ipcMain.on('apollo:page-lang', (event, lang: unknown, sample: unknown) => {
    if (!fromTabMain(event) || typeof lang !== 'string' || typeof sample !== 'string') return;
    b.onPageLang(event.sender, lang.slice(0, 35), sample.slice(0, 5000));
  });
  ipcMain.handle('apollo:translate-texts', (event, texts: unknown) => {
    const ok = Array.isArray(texts) && texts.length <= 200 && texts.every((t) => typeof t === 'string' && t.length <= 10_000)
      && (texts as string[]).reduce((n, t) => n + t.length, 0) <= 60_000;
    if (!fromTabMain(event) || !ok) throw new Error('pedido inválido');
    return b.translateTexts(event.sender, texts as string[]);
  });
  ipcMain.on('apollo:translate-done', (event, ok: unknown) => {
    if (fromTabMain(event)) b.onTranslateDone(event.sender, ok === true);
  });
  // Modo escuro forçado: o site da página está marcado? (só o frame principal de uma página)
  ipcMain.on('apollo:dark-state', (event) => {
    try {
      const frame = event.senderFrame;
      event.returnValue = Boolean(frame && frame === event.sender.mainFrame && b.isPageWebContents(event.sender) && b.isDarkPage(frame.url));
    } catch {
      event.returnValue = false;
    }
  });
  // Impressão digital: semente do ruído (só o frame principal de uma aba ou painel).
  ipcMain.on('apollo:fingerprint', (event) => {
    try {
      const frame = event.senderFrame;
      event.returnValue = frame && frame === event.sender.mainFrame ? b.fingerprintSeed(event.sender, frame.url) : null;
    } catch {
      event.returnValue = null;
    }
  });
  // Notificações: o que o site enxerga (só o frame principal de uma aba ou painel).
  ipcMain.on('apollo:notification-state', (event) => {
    try {
      const frame = event.senderFrame;
      event.returnValue = frame && frame === event.sender.mainFrame ? b.notificationState(event.sender, frame.url) : null;
    } catch {
      event.returnValue = null;
    }
  });
  // Atalho que a página recebeu e não usou (ver PAGE_FIRST): o Apollo age. Só de abas e
  // painéis, só do frame principal, e só atalhos dessa lista.
  ipcMain.on('apollo:page-shortcut', (event, raw: unknown) => {
    if (event.senderFrame !== event.sender.mainFrame || !b.isPageWebContents(event.sender)) return;
    const r = raw as Record<string, unknown> | null;
    if (!r || typeof r.key !== 'string' || r.key.length > 32) return;
    const action = shortcutFor({ type: 'keyDown', key: r.key, control: r.control === true, meta: r.meta === true, shift: r.shift === true, alt: r.alt === true });
    if (action && PAGE_FIRST.has(action)) b.runShortcut(action);
  });
  // Botão "Vídeo flutuante" em cima do vídeo (só do frame principal de uma aba).
  ipcMain.on('apollo:pip-button', (event) => {
    if (event.senderFrame !== event.sender.mainFrame || !b.isPageWebContents(event.sender)) return;
    b.pipFromPage(event.sender);
  });
  // Shift+Alt+clique num link: prévia (só do frame principal de uma aba ou painel).
  ipcMain.on('apollo:link-preview', (event, url: unknown) => {
    if (event.senderFrame !== event.sender.mainFrame || !b.isPageWebContents(event.sender)) return;
    const ws = b.workspaceOfPage(event.sender);
    if (typeof url === 'string' && url.length < 8192 && /^https?:/i.test(url) && ws) b.openPreview(url, ws);
  });
  // Seletor de elementos: o que o usuário escolheu esconder (só do frame principal de uma aba).
  ipcMain.on('apollo:element-picked', (event, selector: unknown) => {
    if (event.senderFrame !== event.sender.mainFrame || !b.isPageWebContents(event.sender)) return;
    b.hideElement(event.sender, selector);
  });
  ipcMain.on('apollo:notification-click', (event) => {
    if (event.senderFrame === event.sender.mainFrame) b.showFromNotification(event.sender);
  });

  // Aberto pelo atalho de um aplicativo (--app=<id>): só a janela dele; a do navegador fica
  // escondida até alguém abrir o Apollo.
  const startApp = appIdFromArgv(process.argv);
  const startsHidden = Boolean(startApp && b.apps().some((a) => a.id === startApp));
  win.once('ready-to-show', () => {
    if (state.maximized) win.maximize();
    if (!startsHidden) win.show();
  });
  if (startsHidden) win.webContents.once('did-finish-load', () => { if (!b.openApp(startApp!)) win.show(); });
  b.appShortcut = (a) => installShortcut(a, {
    exec: launchCommand({ appImage: process.env.APPIMAGE, execPath: process.execPath, packaged: app.isPackaged, appPath: app.getAppPath() }),
    execPath: process.execPath,
    appIcon: path.join(app.getAppPath(), 'assets', 'icon.png'),
    writeShortcut: (file, opts) => shell.writeShortcutLink(file, 'create', opts),
  });
  win.webContents.on('did-finish-load', () => b.start());
  win.loadURL(UI_URL);
  return { win, browser: b };
}

// ------------------------------------------------------------ boot

app.whenReady().then(async () => {
  serveApolloScheme(session.defaultSession);
  const dnsInfo = applyDns(loadSettings());

  if (diagnoseArg) return runDiagnose(diagnoseArg.split('=')[1], dnsInfo);
  if (process.platform === 'darwin') Menu.setApplicationMenu(Menu.buildFromTemplate(macMenuTemplate(app.name)));

  // Widevine (DRM: Netflix, Prime, Spotify…). Não bloqueia a abertura da janela.
  components.whenReady()
    .then(() => console.log('[apollo] componentes:', JSON.stringify(components.status())))
    .catch((err: Error) => console.warn('[apollo] Widevine indisponível:', err.message));

  const userData = app.getPath('userData');
  const db = openDatabase(path.join(userData, 'apollo.db'));
  const store = new Store(db);
  if (store.importLegacyState(path.join(userData, 'state.json'))) {
    console.log('[apollo] estado da v0.1 migrado para o banco (backup: state.json.migrated)');
  }

  // Corretor da sessão padrão (interface) conforme a escolha salva, antes de a janela
  // carregar: senão o Chromium baixa o dicionário em inglês mesmo com o corretor desligado.
  {
    const langs = spellcheckLanguages(parseSpellcheck(store.getKv('spellcheck')));
    session.defaultSession.setSpellCheckerLanguages(langs);
    session.defaultSession.setSpellCheckerEnabled(langs.length > 0);
  }
  const box = await systemSecretBox();
  const { win, browser } = createWindow(store, box);
  // Só nos testes de integração (com o inspetor do Node ligado pelo harness).
  if (process.env.APOLLO_TEST_HOOKS) Object.assign(globalThis, { __apolloTest: { browser, metrics: () => app.getAppMetrics(), clipboard: () => clipboard.readText(), setClipboard: (t: string) => clipboard.writeText(t) } });

  // Bitwarden: requisições pela rede do Chromium (respeita o DNS seguro/Zero Trust).
  const vault = new VaultService(
    store.vaultStorage(),
    box,
    (server, deviceId) => new BitwardenApi(serverUrls(server), (u, i) => net.fetch(u, i), { id: deviceId, name: 'Apollo', type: 14 }),
    () => browser.setVault(vault.info()),
    () => randomUUID(),
  );
  browser.setVault(vault.info());
  browser.setVaultProvider({
    status: () => vault.status(),
    vault: () => vault.unlocked,
    saveLogin: (l) => vault.saveLogin(l),
    updatePassword: (id, p) => vault.updatePassword(id, p),
    savePasskeyNew: (name, uri, pk) => vault.savePasskeyNew(name, uri, pk),
    savePasskeyTo: (id, pk) => vault.savePasskeyTo(id, pk),
    updatePasskeyCounter: (id, cred, n) => vault.updatePasskeyCounter(id, cred, n),
    saveTotpTo: (id, secret) => vault.saveTotpTo(id, secret),
  });
  // Logins enviados nas abas (preload): só do frame principal de uma aba; URL do próprio frame.
  const fromTabFrame = (event: Electron.IpcMainEvent) => {
    const tabId = browser.tabIdOf(event.sender);
    const frame = event.senderFrame;
    return tabId && frame && frame === event.sender.mainFrame ? { tabId, url: frame.url } : null;
  };
  const text = (v: unknown, max = 1024) => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : null);
  ipcMain.on('apollo:login-submitted', (event, data: { username?: unknown; password?: unknown }) => {
    const src = fromTabFrame(event);
    const password = text(data?.password);
    if (src && password) browser.onLoginSubmitted(src.tabId, src.url, text(data?.username), password);
  });
  ipcMain.on('apollo:username-step', (event, username: unknown) => {
    const src = fromTabFrame(event);
    const u = text(username);
    if (src && u) browser.onUsernameStep(src.tabId, src.url, u);
  });
  // Campo de código de verificação apareceu na aba (preload): o Apollo decide se preenche.
  ipcMain.on('apollo:otp-field', (event) => {
    const src = fromTabFrame(event);
    if (src) browser.onOtpField(src.tabId);
  });
  // Passkeys (navigator.credentials da página, pelo preload): só do frame principal de uma
  // aba, e a origem é a do próprio frame (não o que a página diz).
  ipcMain.handle('apollo:webauthn', (event, raw: unknown) => {
    const src = fromTabFrame(event as unknown as Electron.IpcMainEvent);
    let origin: string | null = null;
    try { origin = src ? new URL(src.url).origin : null; } catch { origin = null; }
    if (!src || !origin || origin === 'null') return { error: 'NotAllowedError', message: 'A operação não é permitida aqui.' };
    return browser.passkeyRequest(src.tabId, origin, raw);
  });
  ipcMain.on('apollo:webauthn-cancel', (event, reqId: unknown) => {
    const src = fromTabFrame(event);
    if (src) browser.passkeys.cancel(src.tabId, reqId);
  });
  // Bloqueio automático: tela bloqueada, suspensão e tempo ocioso do sistema.
  powerMonitor.on('lock-screen', () => vault.lock());
  powerMonitor.on('suspend', () => vault.lock());
  setInterval(() => vault.checkIdle(powerMonitor.getSystemIdleTime()), 30_000).unref();
  setInterval(() => { if (vault.unlocked) void vault.sync(); }, 30 * 60_000).unref();

  // DNS: o que está em uso, e mudanças pela tela de configurações.
  let settings: Settings = loadSettings();
  const showDns = (info: { provider?: string }) =>
    browser.setSettings({ dns: { mode: settings.dns.mode, dohUrl: settings.dns.dohUrl, provider: info.provider ?? null } });
  showDns(dnsInfo);
  const testDns = async () => {
    browser.setSettings({ dnsTest: { status: 'testing' } });
    const t0 = Date.now();
    try {
      const res = await session.defaultSession.fetch('https://example.com/', { method: 'HEAD', signal: AbortSignal.timeout(10_000) });
      browser.setSettings({ dnsTest: res.ok ? { status: 'ok', ms: Date.now() - t0 } : { status: 'fail', error: `HTTP ${res.status}` } });
    } catch (err) {
      browser.setSettings({ dnsTest: { status: 'fail', error: (err as Error).message } });
    }
  };

  const updater = setupUpdater(
    (status) => browser.setUpdate(status),
    () => db.exec('PRAGMA wal_checkpoint(TRUNCATE)'),
  );
  // Versão nova / novidades: em qualquer instalação empacotada (ou numa API de teste).
  const updateCheck = new UpdateCheck({
    current: app.getVersion(),
    store,
    api: process.env.APOLLO_UPDATES_API || (app.isPackaged ? RELEASES_API : null),
    canInstall: canSelfUpdate(),
    managedBy: packageType(),
    onChange: () => browser.push(),
  });
  browser.updateCheck = updateCheck;
  updateCheck.start();
  // Sincronização (Google Drive / OneDrive), cifrada com a senha do usuário.
  const sync = new SyncService({
    store,
    box,
    fetch: (url, init) => net.fetch(url, init),
    // Testes: o endereço de login fica em sync.lastAuthUrl (o teste "faz o login").
    openExternal: (url) => { if (!process.env.APOLLO_TEST_HOOKS) void shell.openExternal(url); },
    hooks: browser.syncHooks(),
    onChange: () => browser.push(),
    tickMs: Number(process.env.APOLLO_TEST_SYNC_TICK_MS) || undefined,
    pullMs: Number(process.env.APOLLO_TEST_SYNC_PULL_MS) || undefined,
  });
  browser.syncService = sync;
  void sync.start();

  // Clique numa sugestão da barra de endereço (só da lista de sugestões).
  ipcMain.on('suggest:pick', (event, index: unknown) => {
    if (!browser || !browser.addressPopup.isSender(event) || !Number.isInteger(index)) return;
    browser.pickSuggestion(index as number);
  });

  // Clique num menu por cima da página (só do próprio menu).
  ipcMain.on('popover:pick', (event, raw: unknown) => {
    if (!browser || !browser.popover.isSender(event)) return;
    if (raw === null) return browser.pickPopover(null);
    const r = raw as { itemId?: unknown; action?: unknown; newTab?: unknown } | undefined;
    if (!r || typeof r.itemId !== 'string' || r.itemId.length > 128 || (r.action !== 'open' && r.action !== 'toggle')) return;
    browser.pickPopover({ itemId: r.itemId, action: r.action, newTab: r.newTab === true });
  });

  // Folhas por cima da página (chave do Bitwarden, memória): só a própria folha fala por estes canais,
  // e só com keys que o processo principal mesmo pôs no modelo.
  ipcMain.on('sheet:pick', (event, raw: unknown) => {
    const sheet = browser?.sheetOf(event);
    if (!browser || !sheet) return;
    if (raw === null) return browser.pickSheet(sheet, null);
    if (typeof raw === 'string' && raw.length <= 200) browser.pickSheet(sheet, raw);
  });
  ipcMain.on('sheet:size', (event, raw: unknown) => {
    const sheet = browser?.sheetOf(event);
    if (sheet && typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 && raw <= 10_000) sheet.setContentHeight(raw);
  });

  // Painel de IA: só a própria página do painel fala por este canal.
  ipcMain.on('ai:command', (event, raw: unknown) => {
    if (!browser || !browser.ai.panel.isSender(event)) return;
    try { browser.ai.handlePageCommand(raw); } catch (err) { console.error('[apollo] comando do painel de IA falhou:', err); }
  });

  ipcMain.on('ui:command', (event, raw) => {
    if (!isTrustedSender(event, win.webContents)) return;
    const cmd = parseCommand(raw);
    if (!cmd) return console.warn('[apollo] comando inválido da UI ignorado');
    try {
      runCommand(cmd);
    } catch (err) {
      // Um comando com bug nunca derruba o navegador (nem os dados no log: só o tipo).
      console.error(`[apollo] comando "${cmd.type}" falhou:`, err);
    }
  });

  const runCommand = (cmd: UiCommand): void => {
    if (cmd.type === 'update:download') return updater.download();
    if (cmd.type === 'update:install') return updater.install();
    if (cmd.type === 'update:check') return void updateCheck.check(true);
    if (cmd.type === 'sync:connect') return void sync.connect({ provider: cmd.provider, clientId: cmd.clientId.trim(), clientSecret: cmd.clientSecret?.trim() || null, passphrase: cmd.passphrase });
    if (cmd.type === 'sync:now') return void sync.syncNow();
    if (cmd.type === 'default-browser:set') return void makeDefault();
    if (cmd.type === 'sync:cancel') return sync.cancelConnect();
    if (cmd.type === 'sync:disconnect') return sync.disconnect();
    if (cmd.type === 'update:dismiss') return updateCheck.dismiss();
    if (cmd.type === 'update:skip') return updateCheck.skip();
    if (cmd.type === 'update:open-page') { updateCheck.openPage(); return updateCheck.dismiss(); }
    if (cmd.type === 'settings:dns') {
      settings = { ...settings, dns: { mode: cmd.mode, dohUrl: cmd.dohUrl } };
      saveSettings(settings);
      browser.setSettings({ dnsTest: { status: 'idle' } });
      return showDns(applyDns(settings));
    }
    if (cmd.type === 'settings:test-dns') return void testDns();
    switch (cmd.type) {
      case 'vault:connect': return void vault.connect(cmd.server, cmd.clientId, cmd.clientSecret, cmd.password);
      case 'vault:unlock': return void vault.unlock(cmd.password);
      case 'vault:lock': return vault.lock();
      case 'window:minimize': return win.minimize();
      case 'window:maximize': return win.isMaximized() ? win.unmaximize() : win.maximize();
      case 'window:close': return win.close();
      case 'vault:sync': return void vault.sync();
      case 'vault:disconnect': return vault.disconnect();
      case 'vault:lock-after': return vault.setLockAfter(cmd.minutes);
    }
    browser.handleCommand(cmd);
  };

  // Outra chamada do Apollo (clicar num link em outro app, com o Apollo já aberto).
  app.on('second-instance', (_e, argv) => {
    const appId = appIdFromArgv(argv);
    if (appId && browser.openApp(appId)) return;
    const url = urlFromArgv(argv);
    if (!win.isVisible()) win.show();
    if (url) return browser.openExternalUrl(url);
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  // Aberto já com um link.
  const startUrl = urlFromArgv(process.argv);
  if (startUrl) win.webContents.once('did-finish-load', () => browser.openExternalUrl(startUrl));
  // macOS: links de outros apps (os que chegaram antes vêm agora, com a interface pronta).
  win.webContents.once('did-finish-load', () => openUrls.attach((url) => {
    browser.openExternalUrl(url);
    if (win.isMinimized()) win.restore();
    win.focus();
  }));

  // AppImage que mudou de lugar ou de nome: a entrada do menu volta a apontar para ele.
  if (process.platform === 'linux' && process.env.APPIMAGE) {
    try { retargetDesktopEntry(process.env.APPIMAGE); } catch { /* sem entrada: nada a fazer */ }
  }

  // Navegador padrão: estado e o botão nas Configurações.
  const refreshDefault = () => void isDefaultBrowser().then((v) => { browser.defaultBrowser = v; browser.push(); });
  refreshDefault();
  const makeDefault = async () => {
    try {
      if (process.platform === 'linux' && packageType() === 'aur') {
        // O pacote já instalou a entrada no sistema: só escolhê-la.
        await makeDefaultLinux({ exec: '', iconSvg: null, desktopFile: AUR_DESKTOP_FILE });
      } else if (process.platform === 'linux') {
        const icon = path.join(app.getAppPath(), 'assets', 'icon.svg');
        await makeDefaultLinux({
          exec: launchCommand({ appImage: process.env.APPIMAGE, execPath: process.execPath, packaged: app.isPackaged, appPath: app.getAppPath() }),
          iconSvg: fs.existsSync(icon) ? fs.readFileSync(icon, 'utf8') : null,
        });
      } else {
        // Windows/macOS: registra e abre a tela do sistema (a escolha final é do usuário).
        app.setAsDefaultProtocolClient('http');
        app.setAsDefaultProtocolClient('https');
        if (process.platform === 'win32') void shell.openExternal('ms-settings:defaultapps');
      }
    } catch (err) {
      console.warn('[apollo] não foi possível tornar o navegador padrão:', (err as Error).message);
    }
    refreshDefault();
  };

  // Cookies de sessão: a cada 5 min (protege contra queda) e ao fechar.
  setInterval(() => void browser.saveSessionCookies(), 5 * 60_000).unref();
  let saved = false;
  app.on('before-quit', (event) => {
    if (saved) return;
    event.preventDefault();
    const timeout = new Promise((r) => setTimeout(r, 3000));
    // Apagar ao fechar vem antes: cookies apagados não são guardados como cookies de sessão.
    void Promise.race([browser.clearSitesOnQuit().then(() => browser.saveSessionCookies()), timeout]).finally(() => {
      saved = true;
      app.quit();
    });
  });

  app.on('will-quit', () => {
    vault.lock();
    try { store.deleteTemporaryWorkspaces(); } catch { /* banco indisponível: apaga ao abrir */ }
    try { db.close(); } catch { /* já fechado */ }
  });
});

app.on('window-all-closed', () => {
  // No diagnóstico as janelas são temporárias; quem encerra é o próprio diagnóstico.
  if (!diagnoseArg) app.quit();
});
