// Script de conteúdo do Apollo no Android (extensão embutida do GeckoView): a mesma lógica de
// preencher, perceber login e achar o campo de código do computador (src/preload), falando com
// o app por uma porta nativa. O app decide tudo (o que preencher, se oferece salvar); aqui só
// se mexe nos campos. Gerado em android/app/src/main/assets/vault/ por scripts/build-android-vault.mjs.
import { watchLogins } from '../preload/capture';
import { fillLogin, fillNewPassword, visible } from '../preload/fill';
import { fillOtp, watchOtpField } from '../preload/otp';

interface Port {
  postMessage(msg: unknown): void;
  onMessage: { addListener(fn: (msg: unknown) => void): void };
}
declare const browser: { runtime: { connectNative(app: string): Port } };

export type ToPage =
  | { type: 'fill'; username: string | null; password: string | null }
  | { type: 'fillPassword'; password: string }
  | { type: 'fillOtp'; code: string };

export type FromPage =
  | { type: 'fields'; password: boolean }
  | { type: 'login'; username: string | null; password: string }
  | { type: 'username'; username: string }
  | { type: 'otp' }
  | { type: 'filled'; what: 'login' | 'password' | 'otp'; ok: boolean };

const hasPassword = (doc: Document) => [...doc.querySelectorAll<HTMLInputElement>('input[type=password]')].some(visible);

/** Liga a página ao app. Separado do `browser` para poder testar com um DOM simulado. */
export function attach(doc: Document, port: Port): void {
  const send = (m: FromPage) => port.postMessage(m);
  port.onMessage.addListener((raw) => {
    const m = raw as ToPage;
    if (m?.type === 'fill') {
      const r = fillLogin(doc, m.username, m.password);
      send({ type: 'filled', what: 'login', ok: r.password || r.username });
    } else if (m?.type === 'fillPassword') {
      send({ type: 'filled', what: 'password', ok: fillNewPassword(doc, m.password) > 0 });
    } else if (m?.type === 'fillOtp') {
      send({ type: 'filled', what: 'otp', ok: fillOtp(doc, m.code) });
    }
  });
  watchLogins(doc, (c) => send({ type: 'login', username: c.username, password: c.password }), (u) => send({ type: 'username', username: u }));
  watchOtpField(doc, () => send({ type: 'otp' }));
  // Campo de senha aparecendo (inclusive depois, em páginas que montam o formulário com script).
  let last = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const check = () => {
    timer = null;
    const now = hasPassword(doc);
    if (now !== last) { last = now; send({ type: 'fields', password: now }); }
  };
  new MutationObserver(() => { if (!timer) timer = setTimeout(check, 500); })
    .observe(doc.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'hidden', 'type'] });
  check();
}

if (typeof browser !== 'undefined' && browser.runtime?.connectNative) attach(document, browser.runtime.connectNative('apollo'));
