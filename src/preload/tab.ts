// Preload das ABAS (sites). Roda isolado da página (contextIsolation) e não expõe
// nada a ela: só pede ao processo principal os filtros cosméticos e scriptlets.
import { ipcRenderer, webFrame } from 'electron';
import { installPipButton } from './pip-button';
import { installElementPicker } from './element-picker';
import { DOMMonitor } from '@ghostery/adblocker-content';
import { fillLogin, fillNewPassword } from './fill';
import { fillCard, fillIdentity, type CardData, type IdentityData } from './wallet-fill';
import { fillOtp, watchOtpField } from './otp';
import { watchLogins } from './capture';
import { NOTIFICATION_CLICK_EVENT, notificationShim } from './notifications';
import { fingerprintShim } from './fingerprint';
import { DARK_CSS } from './dark';
import { PageTranslator, sampleText } from './translate';
import { WEBAUTHN_CANCEL, WEBAUTHN_REQUEST, WEBAUTHN_RESPONSE, webauthnShim } from './webauthn';
import { PAGE_FIRST, shortcutFor } from '../main/shortcuts';

// Só a interface do Apollo define onde se arrasta a janela. Sites como o Azure Portal e o Azure
// DevOps marcam o cabeçalho com app-region: drag (para quando instalados como aplicativo); o
// Chromium ignora isso numa aba, mas no Electron a área valia para a janela: a busca no cabeçalho
// não recebia o clique e o duplo clique minimizava a janela. CSS de origem "user" com !important
// vence até o !important do site.
if (window === window.top) webFrame.insertCSS('* { -webkit-app-region: no-drag !important; app-region: no-drag !important; }', { cssOrigin: 'user' });

// Proteção contra impressão digital (ver ./fingerprint): antes de qualquer script do site.
if (window === window.top && /^https?:/.test(location.href)) {
  const seed = ipcRenderer.sendSync('apollo:fingerprint') as number | null;
  if (typeof seed === 'number') void webFrame.executeJavaScript(fingerprintShim(seed)).catch(() => {});
}

// Tradução local (ver ./translate): o idioma da página vai para o Apollo (que decide se
// oferece traduzir); a tradução só começa quando o usuário pede.
if (window === window.top && /^https?:/.test(location.href)) {
  const translator = new PageTranslator(document, (texts) => ipcRenderer.invoke('apollo:translate-texts', texts) as Promise<string[]>);
  window.addEventListener('load', () => {
    setTimeout(() => ipcRenderer.send('apollo:page-lang', document.documentElement.lang || '', sampleText(document)), 300);
  }, { once: true });
  ipcRenderer.on('apollo:translate-start', () => {
    if (translator.isActive) return;
    translator.start().then(() => ipcRenderer.send('apollo:translate-done', true), () => {
      translator.restore();
      ipcRenderer.send('apollo:translate-done', false);
    });
  });
  ipcRenderer.on('apollo:translate-restore', () => translator.restore());
}

// Modo escuro forçado no site (ver ./dark): já na criação do documento; liga/desliga na hora.
if (window === window.top && /^https?:/.test(location.href)) {
  let darkKey: string | null = null;
  const setDark = (on: boolean) => {
    // Origem "autor" (o padrão): o CSS de origem "user" o Electron não consegue remover depois.
    if (on && !darkKey) darkKey = webFrame.insertCSS(DARK_CSS);
    else if (!on && darkKey) { webFrame.removeInsertedCSS(darkKey); darkKey = null; }
  };
  setDark(ipcRenderer.sendSync('apollo:dark-state') === true);
  ipcRenderer.on('apollo:dark', (_e, on: unknown) => setDark(on === true));
}

installPipButton();
installElementPicker();

// Shift+Alt+clique num link: prévia por cima da página (como no Firefox), sem abrir aba.
if (window === window.top) {
  window.addEventListener('click', (e) => {
    if (!e.isTrusted || e.button !== 0 || !e.shiftKey || !e.altKey || e.ctrlKey || e.metaKey) return;
    const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!a || !/^https?:/i.test(a.href)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    ipcRenderer.send('apollo:link-preview', a.href);
  }, true);
}

// Atalhos que a página recebe primeiro (Ctrl+R, Ctrl+F, Ctrl+K…): se ela não usou a tecla,
// o Apollo age. Ouvimos depois dela (bolha no window) e só teclas de verdade (isTrusted):
// um site não consegue mandar o Apollo recarregar ou imprimir sozinho.
if (window === window.top) {
  window.addEventListener('keydown', (e) => {
    if (!e.isTrusted || e.defaultPrevented) return;
    const input = { type: 'keyDown', key: e.key, control: e.ctrlKey, meta: e.metaKey, shift: e.shiftKey, alt: e.altKey };
    const action = shortcutFor(input);
    if (action && PAGE_FIRST.has(action)) {
      e.preventDefault();
      ipcRenderer.send('apollo:page-shortcut', input);
    }
  });
}

// Preenchimento do Bitwarden: só o processo principal envia (mainFrame.send), e só
// depois de conferir que a URL desta página casa com o login.
if (window === window.top) {
  ipcRenderer.on('apollo:fill', (_e, data: { username: string | null; password: string | null }) => {
    fillLogin(document, data?.username ?? null, data?.password ?? null);
  });
  // Cartão e endereço do Bitwarden: só o main manda (mainFrame.send), depois de o usuário escolher.
  ipcRenderer.on('apollo:fill-card', (_e, data: CardData) => { if (data && typeof data === 'object') fillCard(document, data); });
  ipcRenderer.on('apollo:fill-identity', (_e, data: IdentityData) => { if (data && typeof data === 'object') fillIdentity(document, data); });
  ipcRenderer.on('apollo:fill-new-password', (_e, password: string) => {
    if (typeof password === 'string') fillNewPassword(document, password);
  });
  // Código de verificação (TOTP do Bitwarden): o main confere o login com a URL antes de mandar.
  ipcRenderer.on('apollo:fill-otp', (_e, code: string) => {
    if (typeof code === 'string') fillOtp(document, code);
  });
  if (/^https?:/.test(location.href)) {
    window.addEventListener('DOMContentLoaded', () => {
      watchOtpField(document, () => ipcRenderer.send('apollo:otp-field'));
    }, { once: true });
  }
  // Oferecer salvar no Bitwarden: avisa o main quando um login é enviado.
  if (/^https?:/.test(location.href)) {
    watchLogins(document,
      (c) => ipcRenderer.send('apollo:login-submitted', c),
      (u) => ipcRenderer.send('apollo:username-step', u));
  }
}

/**
 * Um único script com todos os scriptlets, como o uBlock faz: as funções nativas
 * (JSON.parse, fetch…) são capturadas uma vez, antes de qualquer scriptlet
 * interceptá-las. Injetados separados, dois json-prune se encadeavam e o player
 * do YouTube não carregava. Cada um isolado num try para um erro não parar os outros.
 */
export function combineScriptlets(scripts: string[]): string {
  return scripts.map((s) => `try {\n${s}\n} catch (e) {}`).join('\n');
}

if (window === window.top && /^https?:/.test(location.href) && typeof Notification === 'function') {
  const state = ipcRenderer.sendSync('apollo:notification-state') as 'ask' | 'allow' | 'deny' | null;
  if (state) void webFrame.executeJavaScript(notificationShim(state === 'ask')).catch(() => {});
  // Só um clique de verdade (ativação do usuário) leva o Apollo para esta aba.
  document.addEventListener(NOTIFICATION_CLICK_EVENT, () => {
    if (navigator.userActivation?.isActive) ipcRenderer.send('apollo:notification-click');
  });
}

// Passkeys pelo Bitwarden: navigator.credentials vira um pedido ao Apollo (ver ./webauthn).
// Só no frame principal; o processo principal confere de novo de onde veio.
if (window === window.top && /^https?:/.test(location.href) && window.isSecureContext) {
  void webFrame.executeJavaScript(webauthnShim()).catch(() => {});
  document.addEventListener(WEBAUTHN_REQUEST, (e) => {
    const detail = (e as CustomEvent).detail;
    if (typeof detail !== 'string') return;
    let id: unknown;
    try { id = (JSON.parse(detail) as { id?: unknown }).id; } catch { return; }
    void ipcRenderer.invoke('apollo:webauthn', detail)
      .catch(() => ({ error: 'NotAllowedError', message: 'A operação não é permitida.' }))
      .then((res: object) => document.dispatchEvent(new CustomEvent(WEBAUTHN_RESPONSE, { detail: JSON.stringify({ ...res, id }) })));
  });
  document.addEventListener(WEBAUTHN_CANCEL, (e) => {
    try { ipcRenderer.send('apollo:webauthn-cancel', (JSON.parse((e as CustomEvent).detail) as { id?: unknown }).id); } catch { /* ignorado */ }
  });
}

if (window === window.top && /^https?:/.test(location.href)) {
  // Síncrono de propósito: scriptlets (ex.: anúncios do YouTube) precisam rodar
  // ANTES dos scripts da página. Trava só esta aba por alguns ms.
  const start = ipcRenderer.sendSync('apollo:cosmetics-start') as { scripts: string[] } | null;
  const scripts = start?.scripts ?? [];
  if (scripts.length) void webFrame.executeJavaScript(combineScriptlets(scripts)).catch(() => {});

  if (start) {
    window.addEventListener('DOMContentLoaded', () => {
      const monitor = new DOMMonitor((update) => {
        if (update.type === 'features') {
          void ipcRenderer.invoke('apollo:cosmetics-dom', { classes: update.classes, ids: update.ids, hrefs: update.hrefs });
        }
      });
      monitor.queryAll(window);
      monitor.start(window);
      window.addEventListener('pagehide', () => monitor.stop(), { once: true });
    }, { once: true });
  }
}
