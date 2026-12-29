// Gerado por scripts/build-android-vault.mjs — não edite à mão.
"use strict";
(() => {
  // src/preload/fill.ts
  var USERNAME_HINT = /user|usuario|login|e-?mail|mail|conta|account|cpf|matr[ií]cula|identifier|loginfmt/i;
  function visible(el) {
    if (el.disabled || el.readOnly || el.type === "hidden" || el.hidden) return false;
    for (let n = el; n; n = n.parentElement) {
      const st = n.ownerDocument.defaultView?.getComputedStyle(n);
      if (n.hidden || st?.display === "none" || st?.visibility === "hidden") return false;
    }
    return true;
  }
  function setValue(el, value) {
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")?.set;
    el.focus();
    if (setter) setter.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }
  var TEXTUAL = /* @__PURE__ */ new Set(["text", "email", "tel", ""]);
  function findUsername(scope, before) {
    const inputs = [...scope.querySelectorAll("input")].filter((i) => TEXTUAL.has(i.type) && visible(i));
    const candidates = before ? inputs.filter((i) => before.compareDocumentPosition(i) & Node.DOCUMENT_POSITION_PRECEDING) : inputs;
    const hinted = candidates.filter((i) => i.autocomplete === "username" || i.type === "email" || USERNAME_HINT.test(`${i.name} ${i.id} ${i.autocomplete} ${i.placeholder}`));
    return (before ? hinted.at(-1) ?? candidates.at(-1) : hinted[0] ?? null) ?? null;
  }
  function fillLogin(doc, username, password) {
    const result = { username: false, password: false };
    const pass = [...doc.querySelectorAll("input[type=password]")].find(visible) ?? null;
    const scope = pass?.form ?? doc;
    const user = findUsername(scope, pass ?? void 0) ?? (pass ? findUsername(doc, pass) : null);
    if (user && username) {
      setValue(user, username);
      result.username = true;
    }
    if (pass && password) {
      setValue(pass, password);
      result.password = true;
    }
    return result;
  }
  function fillNewPassword(doc, password) {
    const fields = [...doc.querySelectorAll("input[type=password]")].filter((i) => visible(i) && !i.value);
    for (const f of fields) setValue(f, password);
    return fields.length;
  }

  // src/preload/capture.ts
  var MAX = 1024;
  function captureLogin(doc) {
    const pass = [...doc.querySelectorAll("input[type=password]")].find((i) => visible(i) && i.value) ?? null;
    if (!pass || pass.value.length > MAX) return null;
    const user = findUsername(pass.form ?? doc, pass) ?? (pass.form ? findUsername(doc, pass) : null);
    const username = user?.value.trim() || null;
    return { username: username && username.length <= MAX ? username : null, password: pass.value };
  }
  function captureUsernameStep(doc) {
    if ([...doc.querySelectorAll("input[type=password]")].some(visible)) return null;
    const v = findUsername(doc)?.value.trim();
    return v && v.length <= MAX ? v : null;
  }
  var SUBMIT_LIKE = "button, input[type=submit], input[type=button], [role=button]";
  function watchLogins(doc, onLogin, onUsername) {
    let last = "";
    let lastAt = 0;
    const check = () => {
      const c = captureLogin(doc);
      if (c) {
        const key = `${c.username}\\u0000${c.password}`;
        if (key === last && Date.now() - lastAt < 3e3) return;
        last = key;
        lastAt = Date.now();
        onLogin(c);
        return;
      }
      const u = captureUsernameStep(doc);
      if (u) onUsername(u);
    };
    doc.addEventListener("submit", check, true);
    doc.addEventListener("click", (e) => {
      if (e.target?.closest?.(SUBMIT_LIKE)) check();
    }, true);
    doc.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && e.target?.matches?.("input")) check();
    }, true);
  }

  // src/preload/otp.ts
  var OTP_HINT = /one-?time|otp|totp|2fa|mfa|two.?factor|verification|verifica|c[oó]digo|\bcode\b|token|authenticator|autenticador|passcode|security.?code|pin\b/i;
  var NOT_OTP = /phone|telefone|celular|zip|cep|postal|captcha|promo|coupon|cupom|search|busca|card|cart[aã]o|cvv|cvc/i;
  var TEXTUAL2 = /* @__PURE__ */ new Set(["text", "tel", "number", ""]);
  var hints = (i) => `${i.name} ${i.id} ${i.autocomplete} ${i.placeholder} ${i.getAttribute("aria-label") ?? ""} ${i.className}`;
  function splitBoxes(doc) {
    const ones = [...doc.querySelectorAll('input[maxlength="1"]')].filter((i) => TEXTUAL2.has(i.type) && visible(i));
    if (ones.length < 4) return null;
    const groups = /* @__PURE__ */ new Map();
    for (const i of ones) {
      const g = i.parentElement?.childElementCount === 1 ? i.parentElement.parentElement : i.parentElement;
      if (!g) continue;
      groups.set(g, [...groups.get(g) ?? [], i]);
    }
    for (const list of groups.values()) if (list.length >= 4 && list.length <= 8) return list;
    return null;
  }
  function findOtpField(doc) {
    const explicit = [...doc.querySelectorAll('input[autocomplete="one-time-code"]')].find((i) => TEXTUAL2.has(i.type) && visible(i));
    if (explicit) return { kind: "single", input: explicit, length: explicit.maxLength > 0 ? explicit.maxLength : null };
    const split = splitBoxes(doc);
    if (split) return { kind: "split", inputs: split };
    const hinted = [...doc.querySelectorAll("input")].filter((i) => TEXTUAL2.has(i.type) && i.maxLength !== 1 && (i.maxLength <= 0 || i.maxLength >= 4 && i.maxLength <= 10) && OTP_HINT.test(hints(i)) && !NOT_OTP.test(hints(i)));
    if (!hinted.length) return null;
    const shown = hinted.filter(visible);
    if (shown.length !== 1) return null;
    if ([...doc.querySelectorAll("input[type=password]")].some(visible)) return null;
    const input = shown[0];
    return { kind: "single", input, length: input.maxLength > 0 ? input.maxLength : null };
  }
  function setValue2(el, value) {
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")?.set;
    el.focus();
    if (setter) setter.call(el, value);
    else el.value = value;
    el.dispatchEvent(new InputEvent("input", { bubbles: true, data: value, inputType: "insertText" }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }
  function fillOtp(doc, code) {
    if (!/^[0-9A-Za-z]{4,10}$/.test(code)) return false;
    const f = findOtpField(doc);
    if (!f) return false;
    if (f.kind === "single") {
      setValue2(f.input, code);
      return true;
    }
    if (f.inputs.length !== code.length) return false;
    f.inputs.forEach((i, n) => setValue2(i, code[n]));
    return true;
  }
  function watchOtpField(doc, onField) {
    let seen = null;
    let timer = null;
    const check = () => {
      timer = null;
      const f = findOtpField(doc);
      const el = f ? f.kind === "single" ? f.input : f.inputs[0] : null;
      if (el && el !== seen) {
        seen = el;
        onField();
      }
    };
    const schedule = () => {
      if (!timer) timer = setTimeout(check, 400);
    };
    const mo = new MutationObserver(schedule);
    mo.observe(doc.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["style", "class", "hidden"] });
    schedule();
    return () => {
      mo.disconnect();
      if (timer) clearTimeout(timer);
    };
  }

  // src/preload/webauthn.ts
  var WEBAUTHN_REQUEST = "apollo-webauthn-request";
  var WEBAUTHN_RESPONSE = "apollo-webauthn-response";
  var WEBAUTHN_CANCEL = "apollo-webauthn-cancel";

  // src/android/vault-content.ts
  var hasPassword = (doc) => [...doc.querySelectorAll("input[type=password]")].some(visible);
  function attach(doc, port) {
    const send = (m) => port.postMessage(m);
    port.onMessage.addListener((raw) => {
      const m = raw;
      if (m?.type === "fill") {
        const r = fillLogin(doc, m.username, m.password);
        send({ type: "filled", what: "login", ok: r.password || r.username });
      } else if (m?.type === "fillPassword") {
        send({ type: "filled", what: "password", ok: fillNewPassword(doc, m.password) > 0 });
      } else if (m?.type === "fillOtp") {
        send({ type: "filled", what: "otp", ok: fillOtp(doc, m.code) });
      } else if (m?.type === "webauthnResponse" && typeof m.detail === "string") {
        doc.dispatchEvent(new CustomEvent(WEBAUTHN_RESPONSE, { detail: m.detail }));
      }
    });
    doc.addEventListener(WEBAUTHN_REQUEST, (e) => {
      const d = e.detail;
      if (typeof d === "string") send({ type: "webauthn", request: d });
    });
    doc.addEventListener(WEBAUTHN_CANCEL, (e) => {
      const d = e.detail;
      if (typeof d === "string") send({ type: "webauthnCancel", request: d });
    });
    watchLogins(doc, (c) => send({ type: "login", username: c.username, password: c.password }), (u) => send({ type: "username", username: u }));
    watchOtpField(doc, () => send({ type: "otp" }));
    let last = false;
    let timer = null;
    const check = () => {
      timer = null;
      const now = hasPassword(doc);
      if (now !== last) {
        last = now;
        send({ type: "fields", password: now });
      }
    };
    new MutationObserver(() => {
      if (!timer) timer = setTimeout(check, 500);
    }).observe(doc.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["style", "class", "hidden", "type"] });
    check();
  }
  if (typeof browser !== "undefined" && browser.runtime?.connectNative) attach(document, browser.runtime.connectNative("apollo"));
})();
