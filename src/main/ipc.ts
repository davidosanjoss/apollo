import type { IpcMainEvent, WebContents } from 'electron';
import { parseAppearance } from '../shared/appearance';
import type { PermissionKind, PopoverItem, UiCommand } from '../shared/types';
import { parseProxySettings } from './proxy';
import { LANGUAGE_NAMES } from './translate/models';
import { DOWNLOAD_KEEP_DAYS, GENERATOR_LENGTHS, GROUP_COLORS, HIDDEN_HIBERNATE_OPTIONS_MIN, PANEL_HIBERNATE_OPTIONS_MIN, PANEL_MAX_WIDTH, PANEL_MIN_WIDTH, HIBERNATE_OPTIONS_MIN, MEMORY_LIMIT_OPTIONS_MB, PERMISSION_LABELS, PRIVACY_LABELS, NOTE_MAX } from '../shared/types';
import { UI_URL } from './protocol';
import { validDohUrl } from './settings';
import { LOCK_OPTIONS_MIN } from './vault/service';
import { validVaultServer } from './vault/api';
import { MODULES } from './modules';
import { SPELLCHECK_MODES } from './spellcheck';
import { MAX_CODE } from './customizations';
import { READER_SIZES } from '../reader/template';
import { AI_PROVIDERS } from '../shared/ai';
import { FOCUS_MAX_SITES, parseFocusSettings } from './focus';
import { SPEECH_RATES } from '../shared/types';
import { VIDEO_GAINS, VIDEO_RATES } from '../shared/video';
import { voiceById } from './tts/voices';
import { isAssistant } from './ai/sites';

const speechRate = (v: unknown): v is number => (SPEECH_RATES as readonly unknown[]).includes(v);

/**
 * Toda mensagem da UI é validada: tem que vir do frame principal da janela do
 * navegador, carregado de apollo://ui, e ter o formato exato de um comando conhecido.
 */
export function isTrustedSender(event: IpcMainEvent, ui: WebContents): boolean {
  return event.sender === ui
    && event.senderFrame === ui.mainFrame
    && (event.senderFrame?.url ?? '').startsWith(UI_URL.replace('index.html', ''));
}

const str = (v: unknown, max = 2048): v is string => typeof v === 'string' && v.length <= max;
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 100_000;
const color = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const kind = (v: unknown): v is PermissionKind => typeof v === 'string' && Object.hasOwn(PERMISSION_LABELS, v);
const decision = (v: unknown) => v === 'allow' || v === 'deny';
const id = (v: unknown): v is string => str(v, 64) && (v as string).length > 0;
const groupColor = (v: unknown) => typeof v === 'string' && (GROUP_COLORS as readonly string[]).includes(v);
const hibernate = (v: unknown) => v === undefined || (HIBERNATE_OPTIONS_MIN as readonly unknown[]).includes(v);
const hiddenHibernate = (v: unknown) => v === undefined || (HIDDEN_HIBERNATE_OPTIONS_MIN as readonly unknown[]).includes(v);
/** Ícone do workspace: um emoji/símbolo curto (no máximo 2 "caracteres" visíveis), ou null. */
export const validIcon = (v: unknown) => v === undefined || v === null
  || (typeof v === 'string' && v.trim() === v && v.length > 0 && v.length <= 16
    && [...new Intl.Segmenter('pt', { granularity: 'grapheme' }).segment(v)].length <= 2 && !/[<>&"'\s]/.test(v));
/** Site de uma nota: nome de host (sem esquema, caminho ou espaços). */
const site = (v: unknown): v is string => str(v, 253) && /^[a-z0-9.-]+$|^\[[0-9a-f:]+\]$/i.test(v as string) && !(v as string).startsWith('.');
const password = (v: unknown) => typeof v === 'string' && v.length > 0 && v.length <= 1024;
const url = (v: unknown): v is string => str(v, 8192) && /^(https?|apollo|file|about|data|view-source):/i.test(v as string);

const ICON_KINDS = new Set(['svg', 'img', 'mark']);
function parsePopover(c: Record<string, unknown>): UiCommand | null {
  if (!str(c.menuId, 64) || !num(c.x) || !num(c.y) || !str(c.title, 200) || !Array.isArray(c.items) || c.items.length > 60) return null;
  if (c.side !== 'left' && c.side !== 'right') return null;
  if (c.align !== 'top' && c.align !== 'bottom') return null;
  const items: PopoverItem[] = [];
  for (const raw of c.items as unknown[]) {
    if (!raw || typeof raw !== 'object') return null;
    const i = raw as Record<string, unknown>;
    if (!str(i.id, 128) || !str(i.label, 300)) return null;
    if (i.hint !== undefined && !str(i.hint, 60)) return null;
    if (i.tooltip !== undefined && !str(i.tooltip, 600)) return null;
    if (i.toggle !== undefined && typeof i.toggle !== 'boolean') return null;
    let icon: PopoverItem['icon'];
    if (i.icon !== undefined) {
      const ic = i.icon as Record<string, unknown> | null;
      if (!ic || typeof ic !== 'object' || !ICON_KINDS.has(ic.kind as string)) return null;
      if (ic.kind === 'svg') { if (!str(ic.d, 600) || !/^[MmLlHhVvCcSsQqTtAaZz0-9 .,-]*$/.test(ic.d)) return null; icon = { kind: 'svg', d: ic.d }; }
      else if (ic.kind === 'img') { if (!str(ic.src, 8192) || !/^(https?:|data:image\/)/i.test(ic.src)) return null; icon = { kind: 'img', src: ic.src }; }
      else { if (!str(ic.text, 4) || !str(ic.color, 32) || !/^#[0-9a-f]{3,8}$/i.test(ic.color)) return null; icon = { kind: 'mark', text: ic.text, color: ic.color }; }
    }
    items.push({ id: i.id, label: i.label, ...(i.hint !== undefined ? { hint: i.hint as string } : {}),
      ...(i.tooltip !== undefined ? { tooltip: i.tooltip as string } : {}), ...(icon ? { icon } : {}),
      ...(i.toggle !== undefined ? { toggle: i.toggle as boolean } : {}) });
  }
  return { type: 'popover:show', menuId: c.menuId, x: c.x, y: c.y, side: c.side, align: c.align, title: c.title, items };
}

export function parseCommand(raw: unknown): UiCommand | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Record<string, unknown>;
  switch (c.type) {
    case 'window:minimize':
    case 'window:maximize':
    case 'window:close': return c as UiCommand;
    case 'tab:new': return (c.url === undefined || url(c.url)) && (c.end === undefined || typeof c.end === 'boolean') ? (c as UiCommand) : null;
    case 'incognito:new': return c.url === undefined || url(c.url) ? (c as UiCommand) : null;
    case 'tab:close':
    case 'tab:activate': return str(c.tabId, 64) ? (c as UiCommand) : null;
    case 'tab:navigate': return url(c.url) ? (c as UiCommand) : null;
    case 'tab:reopen':
    case 'tab:back':
    case 'tab:forward':
    case 'tab:reload':
    case 'tab:focus':
    case 'update:download':
    case 'update:install': return { type: c.type } as UiCommand;
    case 'workspace:switch':
    case 'workspace:delete': return str(c.workspaceId, 64) ? (c as UiCommand) : null;
    case 'workspace:create':
      return str(c.name, 30) && (c.name as string).trim() && color(c.color) && str(c.home, 8192) && hibernate(c.hibernateAfterMin)
        && hiddenHibernate(c.hiddenHibernateMin) && (c.temporary === undefined || typeof c.temporary === 'boolean') && validIcon(c.icon) ? (c as UiCommand) : null;
    case 'workspace:proxy': {
      // A configuração volta normalizada (só o que a validação aceitou).
      const proxy = c.proxy === null ? null : parseProxySettings(c.proxy);
      const okPassword = c.password === undefined || c.password === null || (typeof c.password === 'string' && c.password.length <= 1024);
      return str(c.workspaceId, 64) && (c.proxy === null || proxy) && okPassword
        ? ({ type: c.type, workspaceId: c.workspaceId, proxy, ...(c.password !== undefined ? { password: c.password } : {}) } as UiCommand) : null;
    }
    case 'translate:page':
    case 'translate:restore':
    case 'translate:delete-models':
    case 'reading:toggle':
    case 'dark:toggle':
    case 'qr:show':
    case 'qr:close':
    case 'ai:toggle':
    case 'ai:new-chat':
    case 'ai:reload':
    case 'ai:attach-selection':
    case 'ai:dismiss':
    case 'ai:attach-page':
    case 'capture:show-file':
    case 'capture:close': return { type: c.type } as UiCommand;
    case 'focus:start': return c.minutes === null || (Number.isInteger(c.minutes) && (c.minutes as number) >= 1 && (c.minutes as number) <= 24 * 60)
      ? ({ type: c.type, minutes: c.minutes } as UiCommand) : null;
    case 'focus:stop':
    case 'focus:allow': return { type: c.type } as UiCommand;
    case 'focus:menu': return num(c.x) && num(c.y) ? ({ type: c.type, x: c.x, y: c.y } as UiCommand) : null;
    case 'settings:focus': {
      const s = c.settings as Record<string, unknown> | null;
      if (!s || !Array.isArray(s.sites) || s.sites.length > FOCUS_MAX_SITES || !s.sites.every((x) => str(x, 253))) return null;
      if (!(s.workspaces === null || (Array.isArray(s.workspaces) && s.workspaces.length <= 100 && s.workspaces.every(id)))) return null;
      // Sites e horário passam pela mesma limpeza das configurações guardadas.
      const parsed = parseFocusSettings(JSON.stringify(s));
      if (s.schedule !== null && parsed.schedule === null) return null;
      return { type: c.type, settings: parsed } as UiCommand;
    }
    case 'ai:send-to-menu': return num(c.x) && num(c.y) ? ({ type: c.type, x: c.x, y: c.y } as UiCommand) : null;
    case 'ai:assistant':
    case 'ai:send-to': return isAssistant(c.assistant) ? ({ type: c.type, assistant: c.assistant } as UiCommand) : null;
    case 'settings:ai-assistants': return Array.isArray(c.assistants) && c.assistants.length >= 1 && c.assistants.length <= 4
      && c.assistants.every(isAssistant) && new Set(c.assistants).size === c.assistants.length
      ? ({ type: c.type, assistants: c.assistants } as UiCommand) : null;
    case 'speech:start':
    case 'speech:pause':
    case 'speech:resume':
    case 'speech:stop':
    case 'speech:show-tab':
    case 'speech:delete-voices': return { type: c.type } as UiCommand;
    case 'speech:skip': return c.delta === 1 || c.delta === -1 ? ({ type: c.type, delta: c.delta } as UiCommand) : null;
    case 'speech:rate': return speechRate(c.rate) ? ({ type: c.type, rate: c.rate } as UiCommand) : null;
    case 'speech:played': return Number.isSafeInteger(c.id) && Number.isSafeInteger(c.index) && (c.index as number) >= 0
      ? ({ type: c.type, id: c.id, index: c.index } as UiCommand) : null;
    case 'settings:speech': return (c.voice === 'auto' || (str(c.voice, 64) && voiceById(c.voice) !== null)) && speechRate(c.rate)
      ? ({ type: c.type, voice: c.voice, rate: c.rate } as UiCommand) : null;
    case 'notes:toggle': return { type: c.type } as UiCommand;
    case 'notes:save': return site(c.site) && str(c.text, NOTE_MAX) ? ({ type: c.type, site: c.site, text: c.text } as UiCommand) : null;
    case 'notes:open-site': return site(c.site) ? ({ type: c.type, site: c.site } as UiCommand) : null;
    case 'notes:width': return num(c.width) && c.width >= PANEL_MIN_WIDTH && c.width <= PANEL_MAX_WIDTH ? ({ type: c.type, width: Math.round(c.width) } as UiCommand) : null;
    case 'ai:width': return num(c.width) && c.width >= PANEL_MIN_WIDTH && c.width <= PANEL_MAX_WIDTH ? ({ type: c.type, width: Math.round(c.width) } as UiCommand) : null;
    case 'ai:set-key':
      return AI_PROVIDERS.some((p) => p.id === c.provider) && (c.key === null || (typeof c.key === 'string' && c.key.length <= 512 && !/[\s]/.test(c.key.trim())))
        ? ({ type: c.type, provider: c.provider, key: c.key } as UiCommand) : null;
    case 'capture:start': return c.forAi === undefined || typeof c.forAi === 'boolean' ? ({ type: c.type, forAi: c.forAi === true } as UiCommand) : null;
    case 'capture:mode': return c.mode === 'visible' || c.mode === 'full' ? ({ type: c.type, mode: c.mode } as UiCommand) : null;
    case 'capture:copy':
    case 'capture:save':
    case 'capture:ai': {
      if (c.rect === null) return { type: c.type, rect: null } as UiCommand;
      const r = c.rect as Record<string, unknown> | undefined;
      return r && num(r.x) && num(r.y) && num(r.width) && num(r.height)
        ? ({ type: c.type, rect: { x: r.x, y: r.y, width: r.width, height: r.height } } as UiCommand) : null;
    }
    case 'settings:translate-to': return typeof c.lang === 'string' && Object.hasOwn(LANGUAGE_NAMES, c.lang) ? ({ type: c.type, lang: c.lang } as UiCommand) : null;
    case 'reading:delete-offline': return { type: c.type } as UiCommand;
    case 'settings:gestures':
    case 'settings:reading-offline': return typeof c.on === 'boolean' ? ({ type: c.type, on: c.on } as UiCommand) : null;
    case 'reading:open-offline':
    case 'reading:open':
    case 'reading:remove': return id(c.itemId) ? ({ type: c.type, itemId: c.itemId } as UiCommand) : null;
    case 'reading:mark': return id(c.itemId) && typeof c.read === 'boolean' ? ({ type: c.type, itemId: c.itemId, read: c.read } as UiCommand) : null;
    case 'workspace:proxy-test': return str(c.workspaceId, 64) ? ({ type: c.type, workspaceId: c.workspaceId } as UiCommand) : null;
    case 'workspace:update':
      return str(c.workspaceId, 64) && str(c.name, 30) && (c.name as string).trim() && color(c.color) && str(c.home, 8192)
        && hibernate(c.hibernateAfterMin) && hiddenHibernate(c.hiddenHibernateMin) && validIcon(c.icon) ? (c as UiCommand) : null;
    case 'tab:move':
      return id(c.tabId) && num(c.index) && Number.isInteger(c.index)
        && (c.groupId === undefined || c.groupId === null || id(c.groupId)) ? (c as UiCommand) : null;
    case 'tab:pin': return id(c.tabId) && typeof c.pinned === 'boolean' ? (c as UiCommand) : null;
    case 'tab:keep-awake': return id(c.tabId) && typeof c.keepAwake === 'boolean' ? (c as UiCommand) : null;
    case 'tab:mute': return id(c.tabId) && typeof c.muted === 'boolean' ? { type: c.type, tabId: c.tabId as string, muted: c.muted } : null;
    case 'tabs:mute-all': return typeof c.muted === 'boolean' ? { type: c.type, muted: c.muted } : null;
    case 'tabs:close-duplicates': return { type: c.type };
    case 'preview:bounds': return [c.x, c.y, c.width, c.height].every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 100_000)
      ? { type: c.type, x: c.x as number, y: c.y as number, width: c.width as number, height: c.height as number } : null;
    case 'tab:mini': return id(c.tabId) ? { type: c.type, tabId: c.tabId as string } : null;
    case 'app:install': return id(c.tabId) ? { type: c.type, tabId: c.tabId as string } : null;
    case 'app:open':
    case 'app:remove': return typeof c.appId === 'string' && /^[a-z0-9-]{1,40}$/.test(c.appId) ? { type: c.type, appId: c.appId } : null;
    case 'preview:close':
    case 'preview:open-tab': return { type: c.type };
    case 'page:pick-element':
    case 'page:unhide-elements': return { type: c.type };
    case 'vault:health': return typeof c.online === 'boolean' ? { type: c.type, online: c.online } : null;
    case 'video:rate': return (VIDEO_RATES as readonly unknown[]).includes(c.rate) ? { type: c.type, rate: c.rate as number } : null;
    case 'video:volume': return (VIDEO_GAINS as readonly unknown[]).includes(c.gain) ? { type: c.type, gain: c.gain as number } : null;
    case 'tab:duplicate':
    case 'tab:hibernate':
    case 'tab:reveal':
    case 'tab:hibernate-others':
    case 'tab:close-others':
    case 'tab:close-right':
    case 'group:create': return id(c.tabId) ? (c as UiCommand) : null;
    case 'tab:menu': return id(c.tabId) && num(c.x) && num(c.y) ? (c as UiCommand) : null;
    case 'group:add': return id(c.tabId) && (c.groupId === null || id(c.groupId)) ? (c as UiCommand) : null;
    case 'group:update':
      return id(c.groupId) && str(c.name, 40) && groupColor(c.color) ? (c as UiCommand) : null;
    case 'group:collapse': return id(c.groupId) && typeof c.collapsed === 'boolean' ? (c as UiCommand) : null;
    case 'group:ungroup':
    case 'group:new-tab':
    case 'group:close': return id(c.groupId) ? (c as UiCommand) : null;
    case 'group:save': return id(c.groupId) && typeof c.saved === 'boolean' ? (c as UiCommand) : null;
    case 'saved-group:open':
    case 'saved-group:forget': return id(c.savedId) ? (c as UiCommand) : null;
    case 'saved-group:menu': return id(c.savedId) && num(c.x) && num(c.y) ? (c as UiCommand) : null;
    case 'group:move': return id(c.groupId) && num(c.index) && Number.isInteger(c.index) ? (c as UiCommand) : null;
    case 'group:menu': return id(c.groupId) && num(c.x) && num(c.y) ? (c as UiCommand) : null;
    case 'privacy:set':
      return ['global', 'workspace', 'site'].includes(c.scope as string) && typeof c.feature === 'string'
        && Object.hasOwn(PRIVACY_LABELS, c.feature) && (c.enabled === null || typeof c.enabled === 'boolean')
        && (c.workspaceId === undefined || id(c.workspaceId)) ? (c as UiCommand) : null;
    case 'privacy:pause-tab': return typeof c.paused === 'boolean' ? (c as UiCommand) : null;
    case 'privacy:reset-site': return { type: c.type } as UiCommand;
    case 'privacy:menu':
    case 'permission:menu': return num(c.x) && num(c.y) ? (c as UiCommand) : null;
    case 'settings:dns':
      return ['secure', 'automatic', 'off'].includes(c.mode as string) && (c.dohUrl === null || validDohUrl(c.dohUrl))
        ? (c as UiCommand) : null;
    case 'settings:test-dns': return { type: c.type } as UiCommand;
    case 'settings:spellcheck': return (SPELLCHECK_MODES as unknown[]).includes(c.mode) ? (c as UiCommand) : null;
    case 'vault:connect':
      return validVaultServer(c.server) && typeof c.clientId === 'string' && /^(user|organization)\.[\w-]{1,100}$/.test(c.clientId.trim())
        && str(c.clientSecret, 256) && (c.clientSecret as string).trim() && password(c.password) ? (c as UiCommand) : null;
    case 'vault:unlock': return password(c.password) ? (c as UiCommand) : null;
    case 'vault:lock':
    case 'vault:sync':
    case 'vault:disconnect': return { type: c.type } as UiCommand;
    case 'vault:menu': return num(c.x) && num(c.y) ? (c as UiCommand) : null;
    case 'vault:fill': return id(c.itemId) ? (c as UiCommand) : null;
    case 'vault:copy': return id(c.itemId) && ['username', 'password', 'totp', 'card-number', 'card-code'].includes(c.what as string)
      ? ({ type: c.type, itemId: c.itemId, what: c.what } as UiCommand) : null;
    case 'vault:fill-card':
    case 'vault:fill-identity': return id(c.itemId) ? ({ type: c.type, itemId: c.itemId } as UiCommand) : null;
    case 'vault:open':
    case 'vault:autofill': return { type: c.type } as UiCommand;
    case 'palette:toggle': return typeof c.open === 'boolean' ? (c as UiCommand) : null;
    case 'palette:query': return str(c.text, 500) ? (c as UiCommand) : null;
    case 'address:suggest': return str(c.text, 500) && num(c.x) && num(c.y) && num(c.width) ? (c as UiCommand) : null;
    case 'address:select': return Number.isInteger(c.index) && (c.index as number) >= -1 && (c.index as number) < 50 ? (c as UiCommand) : null;
    case 'address:close': return { type: c.type } as UiCommand;
    case 'settings:history':
    case 'settings:search-suggest': return typeof c.on === 'boolean' ? (c as UiCommand) : null;
    case 'history:clear': return { type: c.type } as UiCommand;
    case 'panel:add':
      return str(c.url, 2048) && /^https?:\/\//i.test(c.url as string) && id(c.workspaceId) && typeof c.mobile === 'boolean' ? (c as UiCommand) : null;
    case 'panel:toggle':
    case 'panel:remove': return id(c.panelId) ? (c as UiCommand) : null;
    case 'panel:set':
      return id(c.panelId) && (c.width === undefined || (Number.isInteger(c.width) && (c.width as number) >= PANEL_MIN_WIDTH && (c.width as number) <= PANEL_MAX_WIDTH))
        && (c.mobile === undefined || typeof c.mobile === 'boolean')
        && (c.hibernateMin === undefined || (PANEL_HIBERNATE_OPTIONS_MIN as readonly unknown[]).includes(c.hibernateMin)) ? (c as UiCommand) : null;
    case 'panel:hibernate': return id(c.panelId) ? (c as UiCommand) : null;
    case 'panel:bounds': return num(c.x) && num(c.y) && num(c.width) && num(c.height) ? (c as UiCommand) : null;
    case 'panel:menu': return id(c.panelId) && num(c.x) && num(c.y) ? (c as UiCommand) : null;
    case 'module:set': return MODULES.some((m) => m.id === c.moduleId) && typeof c.enabled === 'boolean' ? (c as UiCommand) : null;
    case 'custom:save':
      return (c.id === undefined || id(c.id)) && str(c.name, 80) && (c.name as string).trim() && str(c.sites, 1000) && (c.sites as string).trim()
        && typeof c.css === 'string' && c.css.length <= MAX_CODE && typeof c.js === 'string' && c.js.length <= MAX_CODE
        && typeof c.enabled === 'boolean' ? (c as UiCommand) : null;
    case 'custom:delete': return id(c.id) ? (c as UiCommand) : null;
    case 'find:query':
      return str(c.text, 1000) && typeof c.forward === 'boolean' && typeof c.findNext === 'boolean' ? (c as UiCommand) : null;
    case 'default-browser:set': return { type: c.type } as UiCommand;
    case 'settings:vault-match': return c.match === 0 || c.match === 1 ? (c as UiCommand) : null;
    case 'settings:auto-pip':
    case 'settings:google-compat':
    case 'settings:pip-on-top': return typeof c.on === 'boolean' ? (c as UiCommand) : null;
    case 'reader:toggle': return { type: c.type } as UiCommand;
    case 'sync:connect':
      return (c.provider === 'google' || c.provider === 'onedrive') && str(c.clientId, 300) && (c.clientId as string).trim()
        && (c.clientSecret === null || str(c.clientSecret, 300)) && (c.provider === 'onedrive' || (typeof c.clientSecret === 'string' && c.clientSecret.trim()))
        && typeof c.passphrase === 'string' && c.passphrase.length >= 8 && c.passphrase.length <= 200 ? (c as UiCommand) : null;
    case 'sync:now':
    case 'sync:cancel':
    case 'sync:disconnect': return { type: c.type } as UiCommand;
    case 'split:open': return id(c.tabId) ? (c as UiCommand) : null;
    case 'split:close':
    case 'split:swap': return { type: c.type } as UiCommand;
    case 'split:ratio': {
      const ok = (r: unknown) => r === undefined || (typeof r === 'number' && r >= 0.15 && r <= 0.85);
      return (c.ratio !== undefined || c.rowRatio !== undefined) && ok(c.ratio) && ok(c.rowRatio)
        ? { type: c.type, ...(c.ratio !== undefined ? { ratio: c.ratio as number } : {}), ...(c.rowRatio !== undefined ? { rowRatio: c.rowRatio as number } : {}) } : null;
    }
    case 'split:remove': return id(c.tabId) ? { type: c.type, tabId: c.tabId as string } : null;
    case 'split:layout': return c.layout === 'columns' || c.layout === 'grid' ? { type: c.type, layout: c.layout } : null;
    case 'reader:style': {
      const st = c.style as Record<string, unknown> | undefined;
      return st && READER_SIZES.includes(st.size as number) && (st.font === 'serif' || st.font === 'sans')
        && ['light', 'sepia', 'dark'].includes(st.theme as string) && Object.keys(st).length === 3 ? (c as UiCommand) : null;
    }
    case 'update:check':
    case 'update:dismiss':
    case 'update:skip':
    case 'update:open-page':
    case 'tab:pip':
    case 'view:fullscreen':
    case 'tab:print':
    case 'tab:devtools': return { type: c.type } as UiCommand;
    case 'zoom:set': return ['in', 'out', 'reset'].includes(c.dir as string) ? (c as UiCommand) : null;
    case 'download:action':
      return id(c.downloadId) && ['pause', 'resume', 'cancel', 'open', 'show', 'folder', 'remove'].includes(c.action as string) ? (c as UiCommand) : null;
    case 'settings:download-ask': return typeof c.ask === 'boolean' ? (c as UiCommand) : null;
    case 'settings:download-days': return (DOWNLOAD_KEEP_DAYS as readonly unknown[]).includes(c.days) ? (c as UiCommand) : null;
    case 'download:clear':
    case 'find:close':
    case 'bookmark:add': return { type: c.type } as UiCommand;
    case 'bookmark:update':
      return id(c.bookmarkId) && str(c.title, 300) && url(c.url) && (c.parentId === undefined || c.parentId === null || id(c.parentId)) ? (c as UiCommand) : null;
    case 'bookmark:rename': return id(c.bookmarkId) && str(c.title, 300) && (c.title as string).trim() ? (c as UiCommand) : null;
    case 'bookmark:add-folder':
      return str(c.title, 300) && (c.title as string).trim() && (c.parentId === null || id(c.parentId)) ? (c as UiCommand) : null;
    case 'bookmark:remove': return id(c.bookmarkId) ? (c as UiCommand) : null;
    case 'bookmark:move':
      return id(c.bookmarkId) && (c.parentId === null || id(c.parentId)) && num(c.index) && Number.isInteger(c.index) ? (c as UiCommand) : null;
    case 'bookmark:menu':
      return (c.folderId === null || id(c.folderId)) && num(c.x) && num(c.y)
        && (c.from === undefined || (num(c.from) && Number.isInteger(c.from))) ? (c as UiCommand) : null;
    case 'bookmark:context': return (c.bookmarkId === null || id(c.bookmarkId)) && num(c.x) && num(c.y) ? (c as UiCommand) : null;
    case 'settings:bookmark-bar': return typeof c.show === 'boolean' ? (c as UiCommand) : null;
    // Só o que parseAppearance aceita (cores #rrggbb, modos conhecidos); o resto volta ao padrão.
    case 'settings:appearance': return c.appearance && typeof c.appearance === 'object'
      ? { type: c.type, appearance: parseAppearance(c.appearance) } : null;
    case 'import:scan': return { type: c.type } as UiCommand;
    case 'import:bookmarks': return str(c.sourceId, 64) && id(c.workspaceId) ? (c as UiCommand) : null;
    case 'history:view': return typeof c.open === 'boolean' && str(c.query, 500) ? (c as UiCommand) : null;
    case 'history:delete': return url(c.url) ? (c as UiCommand) : null;
    case 'bookmark:open':
      return id(c.bookmarkId) && (c.newTab === undefined || typeof c.newTab === 'boolean') ? (c as UiCommand) : null;
    case 'screen:pick':
      return id(c.requestId) && (c.sourceId === null || str(c.sourceId, 256)) && typeof c.audio === 'boolean' ? (c as UiCommand) : null;
    case 'passkey:answer':
      return id(c.promptId) && (c.choice === null || id(c.choice)) && (c.fallback === undefined || typeof c.fallback === 'boolean') ? (c as UiCommand) : null;
    case 'passkey:use': return id(c.optionId) ? (c as UiCommand) : null;
    case 'vault:fill-totp': return id(c.itemId) ? (c as UiCommand) : null;
    case 'vault:totp-codes': return c.open === undefined || typeof c.open === 'boolean' ? ({ type: c.type, open: c.open === true } as UiCommand) : null;
    case 'totp:scan': return { type: c.type } as UiCommand;
    case 'totp:setup-answer':
      return id(c.setupId) && (c.target === null || id(c.target)) && (c.secret === undefined || str(c.secret, 2048)) ? (c as UiCommand) : null;
    case 'vault:save-answer':
      return id(c.promptId) && ['save', 'dismiss', 'never'].includes(c.action as string) ? (c as UiCommand) : null;
    case 'vault:generate': return typeof c.fill === 'boolean' ? (c as UiCommand) : null;
    case 'vault:generator':
      return (GENERATOR_LENGTHS as readonly unknown[]).includes(c.length) && typeof c.symbols === 'boolean' ? (c as UiCommand) : null;
    case 'vault:lock-after': return (LOCK_OPTIONS_MIN as readonly unknown[]).includes(c.minutes) ? (c as UiCommand) : null;
    case 'memory:toggle': return typeof c.open === 'boolean' ? (c as UiCommand) : null;
    case 'settings:memory-limit': return (MEMORY_LIMIT_OPTIONS_MB as readonly unknown[]).includes(c.mb) ? (c as UiCommand) : null;
    case 'layout:bounds': return num(c.x) && num(c.y) && num(c.width) && num(c.height) ? (c as UiCommand) : null;
    case 'layout:overlay': return typeof c.open === 'boolean' ? (c as UiCommand) : null;
    case 'layout:shot-shown': return Number.isSafeInteger(c.token) ? (c as UiCommand) : null;
    case 'popover:hide': return c as UiCommand;
    case 'popover:show': return parsePopover(c);
    case 'permission:answer':
      return str(c.promptId, 64) && decision(c.decision) && typeof c.remember === 'boolean' ? (c as UiCommand) : null;
    case 'permission:set':
      return str(c.origin, 2048) && kind(c.kind) && (c.decision === null || decision(c.decision)) ? (c as UiCommand) : null;
    default: return null;
  }
}
