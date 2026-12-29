// UI do navegador: sem privilégios. Desenha o estado que o processo principal
// envia e devolve comandos. Toda decisão (abas, sessões, permissões) é do main.
import { ACCENT_PRESETS, customPalette, TINT_PRESETS, type Appearance, type ThemeMode } from '../shared/appearance';
import { GESTURES, STROKE_ARROWS, type Stroke } from '../main/gestures';
import { AI_ASSISTANT_NAMES, type AiAssistant } from '../main/ai/sites';
import type { ApolloApi } from '../preload/ui';
import type { BookmarkInfo, CaptureRect, PageShot, ProxyScheme, DnsMode, DownloadAction, ScreenSource, SpellcheckMode, TotpCodeInfo, GroupInfo, PermissionDecision, PrivacyFeature, UiCommand, UiEvent, UiState, WorkspaceInfo } from '../shared/types';
import type { PasswordHealthItem } from '../shared/types';
import { GENERATOR_LENGTHS, GROUP_COLORS, HIDDEN_HIBERNATE_OPTIONS_MIN, PANEL_DEFAULT_WIDTH, PANEL_MAX_WIDTH, PANEL_MIN_WIDTH, PANEL_SUGGESTIONS, HIBERNATE_OPTIONS_MIN, PERMISSION_LABELS, PRIVACY_LABELS, isHomeUrl } from '../shared/types';
import { normalizeUrl, SEARCH_URL } from '../shared/url';
import { dayLabel, downloadFraction, downloadStatus } from '../shared/format';
import { compareVersions, type Inline, type NoteBlock } from '../shared/release-notes';
import { nextReaderSize, type ReaderStyle } from '../reader/template';
import { clampRatio, splitCells, splitDividers, SPLIT_GAP, SPLIT_MAX } from '../main/split';
import { splitCandidate } from './palette';
import { childrenOf, dropPlace, dropTarget, folderOptions } from './bookmark-tree';
import { hasCustomPermissions, shieldState } from '../shared/shield';
import { reconcile } from './reconcile';
import { AI_PROVIDERS } from '../shared/ai';
import { fold } from '../shared/text';
import { buildStrip, computeDrop, computeGroupDrop, type DropTarget, type StripItem } from './tab-strip';
import { buildItems, readableUrl, type PaletteItem } from './palette';
import { useMacKeys } from './mac-keys';

declare global {
  interface Window { apollo: ApolloApi }
}

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;
const send = (cmd: UiCommand) => window.apollo.send(cmd);

// macOS: semáforo nativo no lugar das bolinhas (CSS body.mac) e ⌘ nas dicas de atalho.
if (window.apollo.platform === 'darwin') {
  document.body.classList.add('mac');
  useMacKeys(document.body);
}

let state: UiState | null = null;
/** Aba cuja URL está na barra de endereço, e se o usuário editou o texto. */
let addressTabId: string | null = null;
let addressEdited = false;
let updateDismissed = false;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}): HTMLElementTagNameMap[K] {
  return Object.assign(document.createElement(tag), props);
}

// ------------------------------------------------------------ render

const stripEls = new Map<string, HTMLElement>();
const workspaceEls = new Map<string, HTMLElement>();

function render(): void {
  if (!state) return;
  const s = state;
  const ws = s.workspaces.find((w) => w.id === s.activeWorkspaceId)!;
  const tab = s.tabs.find((t) => t.id === s.activeTabId) ?? null;

  document.documentElement.style.setProperty('--ws-color', ws.color);
  document.title = `${tab?.title || 'Apollo'} — ${ws.name}`;
  $('#ws-badge').textContent = ws.name;

  // sidebar
  reconcile($('#workspace-list'), workspaceEls, s.workspaces, (w) => w.id, (w) => {
    const b = el('button');
    b.onclick = () => send({ type: 'workspace:switch', workspaceId: w.id });
    b.oncontextmenu = (e) => {
      e.preventDefault();
      const current = state?.workspaces.find((x) => x.id === w.id);
      if (current) openWorkspaceDialog(current);
    };
    return b;
  }, (b, w, i) => {
    b.className = 'ws-btn side-item' + (w.id === ws.id ? ' active' : '') + (w.temporary ? ' temporary' : '') + (w.incognito ? ' incognito' : '');
    let mark = b.querySelector<HTMLElement>('.mark');
    let label = b.querySelector<HTMLElement>('.label');
    if (!mark || !label) {
      mark = el('span', { className: 'mark' });
      label = el('span', { className: 'label' });
      b.replaceChildren(mark, label);
    }
    mark.textContent = w.icon || w.name.trim().charAt(0).toUpperCase() || '?';
    mark.classList.toggle('has-icon', Boolean(w.icon));
    mark.style.background = w.icon ? 'transparent' : w.color;
    label.textContent = w.name;
    b.title = w.incognito ? `Abas anônimas${i < 9 ? ` (Ctrl+${i + 1})` : ''}\nNada fica salvo: logins, cookies e histórico somem ao fechar a última aba anônima`
      : `${w.name}${w.temporary ? ' (temporário)' : ''}${i < 9 ? ` (Ctrl+${i + 1})` : ''}\nClique direito para editar`;
  });

  // abas (com chips de grupo)
  reconcile($('#tabs'), stripEls, buildStrip(s.tabs, s.groups, s.activeTabId), (i) => i.key,
    (i) => (i.kind === 'group' ? createGroupChip(i.group.id) : createTabEl(i.tab.id)),
    (node, i) => (i.kind === 'group' ? updateGroupChip(node, i) : updateTabEl(node, i, s.activeTabId)));

  ($('#back') as HTMLButtonElement).disabled = !tab?.canGoBack;
  ($('#forward') as HTMLButtonElement).disabled = !tab?.canGoForward;

  // Só preserva o texto da barra se o usuário o editou e continua na mesma aba;
  // senão mostra a URL da aba atual (aba vazia = barra vazia).
  const address = $<HTMLInputElement>('#address');
  const keepTyped = addressEdited && document.activeElement === address && addressTabId === (tab?.id ?? null);
  if (!keepTyped) {
    address.value = isHomeUrl(tab?.url) ? '' : tab?.url ?? '';
    addressEdited = false;
  }
  addressTabId = tab?.id ?? null;

  renderHome(s);
  renderSplit(s);
  renderFullscreen(s);
  const readerBtn = $('#reader-btn');
  readerBtn.hidden = !s.reader.available;
  readerBtn.classList.toggle('on', s.reader.active);
  readerBtn.title = s.reader.active ? 'Sair do modo leitura (F9)' : 'Modo leitura (F9)';
  $('#reader-bar').hidden = !s.reader.active;
  $('#offline-bar').hidden = !s.offlineCopy;
  renderSpeech(s);
  $('#focus-bar').hidden = !s.focus.blockedSite;
  if (s.focus.blockedSite) {
    const until = s.focus.until ? ` até ${new Date(s.focus.until).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : '';
    setRich($('#focus-text'), 'Modo foco:', ` ${s.focus.blockedSite} está bloqueado${until}.`);
    $('#focus-stop').textContent = s.focus.reason === 'schedule' ? 'Desligar até o fim do horário' : 'Desligar o modo foco';
  }
  const focusBtn = $('#focus-btn');
  focusBtn.classList.toggle('active', s.focus.active);
  focusBtn.title = s.focus.active
    ? `Modo foco ligado${s.focus.until ? ` até ${new Date(s.focus.until).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : ''}`
    : 'Modo foco (bloquear sites que distraem)';
  if (s.offlineCopy) setRich($('#offline-text'), 'Sem conexão:', ` esta é a cópia offline do "Ler depois", salva ${ago(s.offlineCopy.savedAt)}.`);
  if (s.reader.active) {
    const f = $<HTMLSelectElement>('#reader-font'), t = $<HTMLSelectElement>('#reader-theme');
    if (document.activeElement !== f) f.value = s.reader.style.font;
    if (document.activeElement !== t) t.value = s.reader.style.theme;
  }
  const zoomBtn = $('#zoom-btn');
  zoomBtn.hidden = s.zoom === 100;
  zoomBtn.textContent = `${s.zoom}%`;
  renderDownloads(s);
  renderFind(s);
  renderBookmarks(s);
  renderHistory(s);
  renderImport(s);
  renderPermissionPrompt(s);
  renderSavePrompt(s);
  renderSiteBar(s);
  renderUpdate(s);
  renderUpdateNotice(s);
  renderMemory(s);
  applyTheme(s.settings.appearance);
  renderAppearance(s);
  renderSettings(s);
  renderPreview(s);
  renderVault(s);
  renderPanels(s);
  renderModules(s);
  renderScreenPicker(s);
  renderPasskey(s);
  renderProxyTest(s);
  renderReading(s);
  renderTranslate(s);
  renderQr(s);
  renderCapture(s);
  renderTotpSetup(s);
  renderPalette();
}

// ------------------------------------------------------------ monitor de memória

// O monitor em si é uma folha do processo principal (src/main/memory-sheet.ts), flutuando no canto
// inferior direito da página; aqui só o botão da barra da direita.
function renderMemory(s: UiState): void {
  $('#memory-btn').classList.toggle('active', Boolean(s.memory));
}
$('#memory-btn').onclick = () => send({ type: 'memory:toggle', open: !state?.memory });

// ------------------------------------------------------------ barra de abas

function createTabEl(tabId: string): HTMLElement {
  const item = el('div', { draggable: true });
  item.dataset.tabId = tabId;
  const img = el('img', { alt: '' });
  const letter = el('span', { className: 'letter', hidden: true });
  img.onerror = () => { img.hidden = true; letter.hidden = !item.classList.contains('pinned'); };
  const close = el('button', { className: 'close', textContent: '×', title: 'Fechar (Ctrl+W)' });
  close.onclick = (e) => { e.stopPropagation(); send({ type: 'tab:close', tabId }); };
  // Alto-falante: aparece quando a aba toca som (ou está silenciada); clicar liga/desliga o som.
  const audio = el('button', { className: 'audio', hidden: true });
  audio.onclick = (e) => { e.stopPropagation(); send({ type: 'tab:mute', tabId, muted: !item.classList.contains('muted') }); };
  item.append(img, letter, el('span', { className: 'title' }), audio, close);
  item.onclick = () => send({ type: 'tab:activate', tabId });
  item.onauxclick = (e) => { if (e.button === 1) send({ type: 'tab:close', tabId }); };
  item.oncontextmenu = (e) => { e.preventDefault(); send({ type: 'tab:menu', tabId, x: e.clientX, y: e.clientY }); };
  item.ondragstart = (e) => {
    dragging = tabId;
    e.dataTransfer!.effectAllowed = 'move';
    e.dataTransfer!.setData('text/plain', '');
  };
  item.ondragend = () => { dragging = null; clearDropMarks(); };
  return item;
}

function updateTabEl(item: HTMLElement, i: Extract<StripItem, { kind: 'tab' }>, activeTabId: string | null): void {
  const t = i.tab;
  item.className = ['tab', t.id === activeTabId && 'active', t.dormant && 'dormant', t.loading && 'loading',
    t.pinned && 'pinned', i.group && 'grouped', t.muted && 'muted', (t.audible || t.muted) && 'sound', t.mini && 'mini'].filter(Boolean).join(' ');
  const audio = item.querySelector<HTMLButtonElement>('.audio')!;
  audio.hidden = !t.audible && !t.muted;
  if (!audio.hidden) {
    const icon = t.muted ? 'volume-off' : 'volume';
    if (audio.dataset.icon !== icon) { audio.dataset.icon = icon; audio.replaceChildren(speakerIcon(t.muted)); }
    audio.title = t.muted ? 'Reativar o som (Ctrl+M)' : 'Silenciar a aba (Ctrl+M)';
  }
  item.hidden = i.hidden;
  item.style.setProperty('--group-color', i.group?.color ?? 'transparent');
  item.title = `${t.title || t.url}${t.keepAwake ? '\n(sempre ativa)' : ''}${t.mini ? '\n(na mini janela — clique para trazer de volta)' : ''}`;
  const img = item.querySelector('img')!;
  if (t.favicon) {
    if (img.getAttribute('src') !== t.favicon) { img.hidden = false; img.src = t.favicon; }
  } else {
    img.hidden = true;
    img.removeAttribute('src');
  }
  item.querySelector('.title')!.textContent = t.title || t.url;
  // Sem ícone, a aba fixada (que só mostra o ícone) ficaria vazia: usa a inicial.
  const letter = item.querySelector<HTMLElement>('.letter')!;
  letter.textContent = (t.title || t.url).trim().charAt(0).toUpperCase();
  letter.hidden = !t.pinned || !img.hidden;
}

/** Alto-falante (com um X quando silenciado), desenhado em SVG. */
function speakerIcon(muted: boolean): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  const path = (d: string) => { const p = document.createElementNS(ns, 'path'); p.setAttribute('d', d); svg.append(p); };
  path('M2.5 6h2.5l3.5-3v10l-3.5-3h-2.5z');
  if (muted) path('M11 6l3.5 4M14.5 6l-3.5 4');
  else { path('M10.8 5.7a3.2 3.2 0 0 1 0 4.6'); path('M12.6 3.9a5.8 5.8 0 0 1 0 8.2'); }
  return svg;
}

function createGroupChip(groupId: string): HTMLElement {
  const chip = el('div', { className: 'group-chip', draggable: true });
  chip.dataset.groupId = groupId;
  // Arrastar o chip leva o grupo inteiro (para entre abas ou outros grupos).
  chip.ondragstart = (e) => {
    draggingGroup = groupId;
    e.dataTransfer!.effectAllowed = 'move';
    e.dataTransfer!.setData('text/plain', '');
  };
  chip.ondragend = () => { draggingGroup = null; clearDropMarks(); };
  chip.onclick = () => {
    const g = state?.groups.find((x) => x.id === groupId);
    if (g) send({ type: 'group:collapse', groupId, collapsed: !g.collapsed });
  };
  chip.oncontextmenu = (e) => { e.preventDefault(); send({ type: 'group:menu', groupId, x: e.clientX, y: e.clientY }); };
  return chip;
}

function updateGroupChip(chip: HTMLElement, i: Extract<StripItem, { kind: 'group' }>): void {
  const g = i.group;
  chip.style.setProperty('--group-color', g.color);
  chip.classList.toggle('collapsed', g.collapsed);
  chip.classList.toggle('unnamed', !g.name);
  chip.classList.toggle('saved', g.saved);
  // Recolhido mostra quantas abas tem: "Faculdade (3)", ou "(3)" sem nome.
  chip.textContent = g.collapsed ? `${g.name ? `${g.name} ` : ''}(${i.count})` : g.name;
  chip.title = `${g.name || 'Grupo'}${g.saved ? ' (salvo no workspace)' : ''} — clique para ${g.collapsed ? 'expandir' : 'recolher'}; botão direito para opções`;
}

// Arrastar e soltar abas.
let dragging: string | null = null;
let draggingGroup: string | null = null;

function clearDropMarks(): void {
  document.querySelectorAll('.drop-before, .drop-after').forEach((n) => n.classList.remove('drop-before', 'drop-after'));
}

function dropTargetAt(e: DragEvent): { target: DropTarget; node: HTMLElement | null } {
  const node = (e.target as HTMLElement).closest<HTMLElement>('.tab, .group-chip');
  if (node?.dataset.groupId) return { target: { kind: 'group', id: node.dataset.groupId }, node };
  if (node?.dataset.tabId) {
    const r = node.getBoundingClientRect();
    return { target: { kind: 'tab', id: node.dataset.tabId, after: e.clientX > r.left + r.width / 2 }, node };
  }
  return { target: { kind: 'end' }, node: null };
}

const tabsBar = $('#tabs');
tabsBar.addEventListener('dragover', (e) => {
  if (!dragging && !draggingGroup) return;
  e.preventDefault();
  clearDropMarks();
  const { target, node } = dropTargetAt(e);
  if (node) node.classList.add(target.kind === 'tab' && target.after ? 'drop-after' : 'drop-before');
});
tabsBar.addEventListener('dragleave', (e) => { if (e.target === tabsBar) clearDropMarks(); });
tabsBar.addEventListener('drop', (e) => {
  e.preventDefault();
  clearDropMarks();
  if (draggingGroup && state) {
    const index = computeGroupDrop(state.tabs, draggingGroup, dropTargetAt(e).target);
    if (index !== null) send({ type: 'group:move', groupId: draggingGroup, index });
    draggingGroup = null;
    return;
  }
  if (!dragging || !state) return;
  const drop = computeDrop(state.tabs, dragging, dropTargetAt(e).target);
  if (drop) send({ type: 'tab:move', tabId: dragging, index: drop.index, ...(drop.groupId !== undefined ? { groupId: drop.groupId } : {}) });
  dragging = null;
});

// ------------------------------------------------------------ página inicial (sem processo)

let homeTimer: ReturnType<typeof setTimeout> | null = null;
function homeTick(): void {
  const now = new Date();
  const h = now.getHours();
  $('#home-greeting').textContent = h < 5 ? 'Boa noite' : h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
  $('#home-clock').textContent = now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  $('#home-date').textContent = now.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
  // Próxima virada de minuto (sem timer a cada segundo; parado quando a página inicial some).
  homeTimer = setTimeout(homeTick, (60 - now.getSeconds()) * 1000);
}

function renderHome(s: UiState): void {
  const tab = s.tabs.find((t) => t.id === s.activeTabId);
  const show = Boolean(tab && isHomeUrl(tab.url) && !tab.live);
  const view = $('#home-view');
  if (show === !view.hidden) return;
  view.hidden = !show;
  if (show) homeTick();
  else if (homeTimer) { clearTimeout(homeTimer); homeTimer = null; }
}

$('#home-search').addEventListener('submit', (e) => {
  e.preventDefault();
  const q = $<HTMLInputElement>('#home-q');
  const url = normalizeUrl(q.value);
  if (!url) return;
  q.value = '';
  send({ type: 'tab:navigate', url });
});

// ------------------------------------------------------------ tela dividida

/** Divisórias e faixa da parte ativa, na mesma conta do processo principal. */
function renderSplit(s: UiState): void {
  const sp = s.split;
  const box = $('#split-dividers');
  const bar = $('#split-bar');
  for (const t of document.querySelectorAll<HTMLElement>('#tabs .tab')) {
    t.classList.toggle('in-split', Boolean(sp && sp.tabs.includes(t.dataset.tabId ?? '')));
  }
  const shown = Boolean(sp && s.activeTabId && sp.tabs.includes(s.activeTabId));
  box.hidden = !shown;
  bar.hidden = !shown;
  if (!sp || !shown) return;
  const views = $('#views');
  const area = { x: 0, y: 0, width: views.clientWidth, height: views.clientHeight };
  const dividers = splitDividers(area, sp);
  // Recria só quando muda a quantidade (arrastando, os elementos continuam os mesmos).
  if (box.children.length !== dividers.length) {
    box.replaceChildren(...dividers.map(() => el('div', { className: 'split-divider' })));
  }
  dividers.forEach((d, i) => {
    const node = box.children[i] as HTMLElement;
    node.className = `split-divider ${d.axis}${d.drag ? '' : ' fixed'}`;
    node.dataset.drag = d.drag ?? '';
    node.title = d.drag ? 'Arraste para ajustar · duplo clique: meio a meio' : '';
    Object.assign(node.style, { left: `${d.x}px`, top: `${d.y}px`, width: `${d.width}px`, height: `${d.height}px` });
  });
  const cell = splitCells(area, sp)[sp.tabs.indexOf(s.activeTabId!)];
  Object.assign(bar.style, { left: `${cell.x}px`, top: `${cell.y}px`, width: `${cell.width}px` });
}

{
  const box = $('#split-dividers');
  let raf = 0;
  const target = (e: Event) => (e.target as HTMLElement).closest<HTMLElement>('.split-divider[data-drag="ratio"], .split-divider[data-drag="rowRatio"]');
  box.addEventListener('pointerdown', (e) => {
    const d = target(e);
    if (!d) return;
    d.setPointerCapture(e.pointerId);
    d.classList.add('dragging');
  });
  box.addEventListener('pointermove', (e) => {
    const d = target(e);
    if (!d || !d.hasPointerCapture(e.pointerId)) return;
    const r = $('#views').getBoundingClientRect();
    const rows = d.dataset.drag === 'rowRatio';
    const value = clampRatio(rows
      ? (e.clientY - r.top - SPLIT_GAP / 2) / Math.max(1, r.height - SPLIT_GAP)
      : (e.clientX - r.left - SPLIT_GAP / 2) / Math.max(1, r.width - SPLIT_GAP));
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => send(rows ? { type: 'split:ratio', rowRatio: value } : { type: 'split:ratio', ratio: value }));
  });
  const end = (e: PointerEvent) => {
    const d = target(e);
    if (!d) return;
    d.classList.remove('dragging');
    if (d.hasPointerCapture(e.pointerId)) d.releasePointerCapture(e.pointerId);
  };
  box.addEventListener('pointerup', end);
  box.addEventListener('pointercancel', end);
  box.addEventListener('dblclick', (e) => {
    const d = target(e);
    if (d) send(d.dataset.drag === 'rowRatio' ? { type: 'split:ratio', rowRatio: 0.5 } : { type: 'split:ratio', ratio: 0.5 });
  });
  new ResizeObserver(() => { if (state) renderSplit(state); }).observe($('#views'));
}

// ------------------------------------------------------------ tela cheia (F11)

let lastFullscreen: UiState['fullscreen'] = null;
let hintTimer: ReturnType<typeof setTimeout> | null = null;
function renderFullscreen(s: UiState): void {
  document.body.classList.toggle('fullscreen', s.fullscreen !== null);
  if (s.fullscreen === lastFullscreen) return;
  lastFullscreen = s.fullscreen;
  // Regressão: ao sair da tela cheia de um vídeo, a página continuava cobrindo a janela. Coberta,
  // a interface não desenha quadros e o ResizeObserver não avisava o espaço de volta (o main
  // esperava o aviso para tirar a página da frente). O tamanho vai direto, medido agora.
  sendBounds();
  // Aviso de como sair (só no F11; vídeo tem o próprio Esc). A página fica por cima do HTML,
  // então o aviso aparece na faixa da interface por 2,5 s.
  const hint = $('#fullscreen-hint');
  hint.hidden = s.fullscreen !== 'window';
  if (hintTimer) clearTimeout(hintTimer);
  if (!hint.hidden) hintTimer = setTimeout(() => { hint.hidden = true; }, 2500);
}

// ------------------------------------------------------------ downloads

const downloadsDialog = $<HTMLDialogElement>('#downloads-dialog');
let knownDownloads = new Set<string>();

function renderDownloads(s: UiState): void {
  const btn = $('#downloads-btn');
  const running = s.downloads.filter((d) => d.state === 'progressing' || d.state === 'paused');
  // Anel de progresso: soma de tudo o que está baixando (tamanho conhecido).
  const known = running.filter((d) => d.total > 0);
  const p = known.length ? known.reduce((a, d) => a + d.received, 0) / known.reduce((a, d) => a + d.total, 0) : 0;
  btn.classList.toggle('running', running.length > 0);
  btn.style.setProperty('--p', String(p));
  const badge = $('#downloads-active');
  badge.hidden = running.length === 0;
  badge.textContent = String(running.length);
  btn.title = running.length ? `Downloads: ${running.length} em andamento` : 'Downloads';
  // Download novo: o botão pisca (sem abrir nada por cima da página).
  const ids = new Set(s.downloads.map((d) => d.id));
  if ([...ids].some((id) => !knownDownloads.has(id)) && knownDownloads.size + ids.size > 0) {
    btn.classList.remove('pulse');
    void btn.offsetWidth; // reinicia a animação
    btn.classList.add('pulse');
  }
  knownDownloads = ids;
  if (downloadsDialog.open) renderDownloadList(s);
  renderDownloadPill(running, p);
}

/** Botão de progresso na barra de cima (só enquanto baixa); o clique abre a pasta. */
let pillDownload: string | null = null;
function renderDownloadPill(running: UiState['downloads'], p: number): void {
  const pill = $('#dl-pill');
  pill.hidden = running.length === 0;
  document.body.classList.toggle('downloading', running.length > 0);
  if (!running.length) { pillDownload = null; return; }
  const first = running[0];
  pillDownload = first.id;
  const pct = running.some((d) => d.total > 0) ? Math.round(p * 100) : null;
  $('#dl-name').textContent = running.length > 1 ? `${running.length} downloads` : first.filename;
  const detail = running.length > 1 ? `${pct ?? '…'}%` : `${pct !== null ? `${pct}% · ` : ''}${downloadStatus(first)}`;
  $('#dl-detail').textContent = `${detail} · abrir a pasta`;
  $('#dl-ring').style.strokeDashoffset = String(100 - (pct ?? 0));
  pill.setAttribute('aria-label', `Download: ${$('#dl-name').textContent}, ${detail}. Clique para abrir a pasta`);
}
$('#dl-pill').onclick = () => { if (pillDownload) send({ type: 'download:action', downloadId: pillDownload, action: 'folder' }); };

const fileExt = (name: string) => {
  const m = /\.([a-z0-9]{1,6})$/i.exec(name);
  return m ? m[1].slice(0, 4).toUpperCase() : 'ARQ';
};
function renderDownloadList(s: UiState): void {
  const act = (id: string, action: DownloadAction) => () => send({ type: 'download:action', downloadId: id, action });
  const button = (label: string, title: string, onclick: () => void) => {
    const b = el('button', { type: 'button', className: 'soft', textContent: label, title });
    b.onclick = onclick;
    return b;
  };
  const withPath = s.downloads.find((d) => d.state === 'completed');
  ($<HTMLButtonElement>('#downloads-folder')).hidden = !withPath;
  if (!s.downloads.length) {
    $('#downloads-list').replaceChildren(el('li', { className: 'empty', textContent: 'Nenhum download recente.' }));
    return;
  }
  $('#downloads-list').replaceChildren(...s.downloads.map((d) => {
    const li = el('li');
    li.dataset.downloadId = d.id;
    const done = d.state === 'completed';
    const running = d.state === 'progressing' || d.state === 'paused';
    const name = el('span', { className: `name${done ? ' done' : ''}`, textContent: d.filename, title: d.url });
    if (done) name.onclick = act(d.id, 'open');
    const day = dayLabel(d.startedAt, Date.now());
    const status = el('span', { className: `status${d.state === 'interrupted' ? ' failed' : ''}`,
      textContent: day === 'Hoje' ? downloadStatus(d) : `${downloadStatus(d)} · ${day}` });
    const info = el('span', { className: 'info' });
    info.append(name);
    const f = downloadFraction(d);
    if (running && f !== null) {
      const bar = el('progress');
      bar.max = 1;
      bar.value = f;
      info.append(bar);
    }
    info.append(status);
    const actions = el('span', { className: 'actions' });
    if (d.state === 'progressing') actions.append(button('Pausar', 'Pausar', act(d.id, 'pause')));
    if (d.state === 'paused') actions.append(button('Retomar', 'Retomar', act(d.id, 'resume')));
    if (running) actions.append(button('Cancelar', 'Cancelar', act(d.id, 'cancel')));
    if (done) actions.append(button('Mostrar na pasta', 'Mostrar na pasta', act(d.id, 'show')));
    if (!running) {
      const rm = el('button', { type: 'button', className: 'icon-btn', title: 'Tirar da lista' });
      rm.innerHTML = '<svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
      rm.onclick = act(d.id, 'remove');
      actions.append(rm);
    }
    li.append(el('span', { className: 'ext', textContent: fileExt(d.filename) }), info, actions);
    return li;
  }));
}
$('#downloads-folder').onclick = () => {
  const d = state?.downloads.find((x) => x.state === 'completed');
  if (d) send({ type: 'download:action', downloadId: d.id, action: 'folder' });
};
// Listas em folha (downloads, histórico): sem botão "Fechar"; Esc ou clique fora fecham.
for (const d of document.querySelectorAll<HTMLDialogElement>('dialog.sheet')) {
  d.addEventListener('mousedown', (e) => { if (e.target === d) d.close(); });
}

$('#downloads-btn').onclick = () => {
  if (!state) return;
  for (const d of document.querySelectorAll<HTMLDialogElement>('dialog[open]')) d.close();
  renderDownloadList(state);
  downloadsDialog.showModal();
};
$('#downloads-clear').onclick = () => send({ type: 'download:clear' });

// ------------------------------------------------------------ localizar na página (Ctrl+F)

const findBar = $('#find-bar');
const findInput = $<HTMLInputElement>('#find-input');
let findTabId: string | null = null;

function openFind(): void {
  const tab = state?.tabs.find((t) => t.id === state?.activeTabId);
  if (!tab?.live) return; // página inicial / aba sem página: nada para buscar
  findTabId = tab.id;
  findBar.hidden = false;
  findInput.focus();
  findInput.select();
  if (findInput.value) send({ type: 'find:query', text: findInput.value, forward: true, findNext: false });
}

function closeFind(focusPage = true): void {
  if (findBar.hidden) return;
  findBar.hidden = true;
  findTabId = null;
  send({ type: 'find:close' });
  if (focusPage) send({ type: 'tab:focus' });
}

function renderFind(s: UiState): void {
  if (findBar.hidden) return;
  if (s.activeTabId !== findTabId) { closeFind(false); return; } // trocou de aba
  const f = s.find;
  const count = $('#find-count');
  if (!f || !f.text) { count.textContent = ''; findInput.classList.remove('none'); return; }
  count.textContent = f.matches ? `${f.active} de ${f.matches}` : 'Nenhum resultado';
  findInput.classList.toggle('none', f.matches === 0);
}

const findStep = (forward: boolean) => {
  if (findInput.value) send({ type: 'find:query', text: findInput.value, forward, findNext: true });
};
findInput.addEventListener('input', () => send({ type: 'find:query', text: findInput.value, forward: true, findNext: false }));
findInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); findStep(!e.shiftKey); }
  else if (e.key === 'Escape') { e.preventDefault(); closeFind(); }
});
$('#find-next').onclick = () => findStep(true);
$('#find-prev').onclick = () => findStep(false);
$('#find-close').onclick = () => closeFind();

// ------------------------------------------------------------ favoritos (barra, pastas, gerenciador)

const bookmarkDialog = $<HTMLDialogElement>('#bookmark-dialog');
/** O que o diálogo está fazendo: editar favorito, renomear pasta ou criar pasta. */
let bookmarkMode: { kind: 'edit'; id: string } | { kind: 'folder'; id: string } | { kind: 'new-folder'; parentId: string | null } | null = null;
/** Esperando o favorito recém-criado aparecer no estado para abrir o diálogo. */
let bookmarkPending = false;

function fillFolderSelect(selected: string | null, exclude: string | null): void {
  const sel = $<HTMLSelectElement>('#bookmark-folder');
  sel.replaceChildren(...folderOptions(state?.bookmarks ?? [], exclude).map((o) => {
    const opt = el('option', { value: o.id ?? '', textContent: o.label });
    opt.selected = o.id === selected;
    return opt;
  }));
}

function showBookmarkDialog(title: string, name: string, opts: { url?: string; folder?: string | null; exclude?: string | null; removable: boolean; saveLabel?: string }): void {
  $('#bookmark-dialog-title').textContent = title;
  $<HTMLInputElement>('#bookmark-title').value = name;
  const url = $<HTMLInputElement>('#bookmark-url');
  $('#bookmark-url-row').hidden = opts.url === undefined;
  url.required = opts.url !== undefined;
  url.value = opts.url ?? '';
  $('#bookmark-folder-row').hidden = opts.folder === undefined;
  if (opts.folder !== undefined) fillFolderSelect(opts.folder, opts.exclude ?? null);
  $('#bookmark-hint').hidden = opts.url === undefined;
  $('#bookmark-remove').hidden = !opts.removable;
  $<HTMLButtonElement>('#bookmark-form button[type="submit"]').textContent = opts.saveLabel ?? 'Salvar';
  if (!bookmarkDialog.open) {
    for (const d of document.querySelectorAll<HTMLDialogElement>('dialog[open]')) if (d.id !== 'bookmarks-manager') d.close();
    bookmarkDialog.showModal();
  }
  $<HTMLInputElement>('#bookmark-title').select();
}

function openBookmarkDialog(id: string): void {
  const b = state?.bookmarks.find((x) => x.id === id);
  if (!b) return;
  if (b.folder) {
    bookmarkMode = { kind: 'folder', id };
    showBookmarkDialog('Renomear pasta', b.title, { removable: true });
  } else {
    bookmarkMode = { kind: 'edit', id };
    showBookmarkDialog('Favorito', b.title, { url: b.url, folder: b.parentId, removable: true });
  }
}

function openNewFolderDialog(parentId: string | null): void {
  bookmarkMode = { kind: 'new-folder', parentId };
  showBookmarkDialog('Nova pasta', '', { folder: parentId, removable: false, saveLabel: 'Criar' });
}

/** Estrela / Ctrl+K: marca a página (se ainda não for) e abre o diálogo para editar. */
function bookmarkCurrent(): void {
  if (state?.activeBookmarkId) { openBookmarkDialog(state.activeBookmarkId); return; }
  bookmarkPending = true;
  send({ type: 'bookmark:add' });
}

$('#bookmark-btn').onclick = bookmarkCurrent;
$('#zoom-btn').onclick = () => send({ type: 'zoom:set', dir: 'reset' });
$('#reader-btn').onclick = () => send({ type: 'reader:toggle' });

// --- leitura em voz alta: o áudio de cada trecho chega pronto do main e toca aqui (Web Audio).

let speechCtx: AudioContext | null = null;
let speechSrc: AudioBufferSourceNode | null = null;
let speechState: UiState['speech'] = null;

function stopSpeechAudio(): void {
  const src = speechSrc;
  speechSrc = null;
  if (src) { src.onended = null; try { src.stop(); } catch { /* já parou */ } }
}

function playSpeech(id: number, index: number, samples: Float32Array, sampleRate: number): void {
  if (!speechState || speechState.id !== id) return; // leitura que já parou
  speechCtx ??= new AudioContext();
  stopSpeechAudio();
  const buf = speechCtx.createBuffer(1, samples.length, sampleRate);
  buf.copyToChannel(new Float32Array(samples), 0);
  const src = speechCtx.createBufferSource();
  src.buffer = buf;
  src.connect(speechCtx.destination);
  src.onended = () => {
    if (speechSrc !== src) return;
    speechSrc = null;
    send({ type: 'speech:played', id, index });
  };
  speechSrc = src;
  src.start();
  if (speechState.status === 'paused') void speechCtx.suspend(); else void speechCtx.resume();
}

function renderSpeech(s: UiState): void {
  const sp = s.speech;
  speechState = sp;
  if (!sp) stopSpeechAudio();
  if (speechCtx) {
    if (sp?.status === 'paused' && speechCtx.state === 'running') void speechCtx.suspend();
    else if (sp && sp.status !== 'paused' && speechCtx.state === 'suspended') void speechCtx.resume();
  }
  const tab = s.tabs.find((t) => t.id === s.activeTabId);
  $('#speech-btn').hidden = !sp && !(tab?.live && /^(https?|file):/i.test(tab.url));
  $('#speech-btn').classList.toggle('on', Boolean(sp));
  $('#speech-btn').title = sp ? 'Parar a leitura em voz alta (Ctrl+Shift+U)' : 'Ler em voz alta (Ctrl+Shift+U)';
  $('#speech-bar').hidden = !sp;
  if (!sp) return;
  const text = $('#speech-text');
  text.classList.toggle('error', sp.status === 'error');
  text.textContent = sp.status === 'error' ? sp.error ?? 'A leitura falhou.'
    : sp.status === 'downloading' ? `Baixando a voz ${sp.voice} (${sp.downloadMb} MB, só na primeira vez)…`
    : sp.status === 'loading' && sp.index === 0 ? `Preparando a voz ${sp.voice}…`
    : sp.sentence;
  text.title = sp.title;
  $('#speech-title').textContent = `Lendo: ${sp.title}`;
  $('#speech-pos').textContent = `Trecho ${sp.index + 1} de ${sp.total}`;
  const play = $('#speech-play');
  const paused = sp.status === 'paused' || sp.status === 'error';
  play.classList.toggle('paused', paused);
  play.title = sp.status === 'error' ? 'Tentar de novo' : paused ? 'Continuar' : 'Pausar';
  ($('#speech-prev') as HTMLButtonElement).disabled = sp.index === 0;
  ($('#speech-next') as HTMLButtonElement).disabled = sp.index >= sp.total - 1;
  const rate = $<HTMLSelectElement>('#speech-rate');
  if (document.activeElement !== rate) rate.value = String(sp.rate);
  $('#speech-tab').hidden = sp.tabId === s.activeTabId;
}

$('#speech-btn').onclick = () => send(speechState ? { type: 'speech:stop' } : { type: 'speech:start' });
$('#speech-play').onclick = () => send(speechState?.status === 'paused' || speechState?.status === 'error' ? { type: 'speech:resume' } : { type: 'speech:pause' });
$('#speech-prev').onclick = () => send({ type: 'speech:skip', delta: -1 });
$('#speech-next').onclick = () => send({ type: 'speech:skip', delta: 1 });
$('#speech-stop').onclick = () => send({ type: 'speech:stop' });
$('#speech-tab').onclick = () => send({ type: 'speech:show-tab' });
$<HTMLSelectElement>('#speech-rate').onchange = (e) => send({ type: 'speech:rate', rate: Number((e.target as HTMLSelectElement).value) });
$('#reader-exit').onclick = () => send({ type: 'reader:toggle' });
$('#offline-retry').onclick = () => send({ type: 'tab:reload' });
$('#focus-allow').onclick = () => send({ type: 'focus:allow' });
$('#focus-stop').onclick = () => send({ type: 'focus:stop' });
$('#focus-btn').onclick = () => {
  const r = railAnchor($('#focus-btn')).getBoundingClientRect();
  send({ type: 'focus:menu', x: r.left, y: r.top });
};
const readerStyle = (patch: Partial<ReaderStyle>) => { if (state) send({ type: 'reader:style', style: { ...state.reader.style, ...patch } }); };
$('#reader-smaller').onclick = () => state && readerStyle({ size: nextReaderSize(state.reader.style.size, -1) });
$('#reader-bigger').onclick = () => state && readerStyle({ size: nextReaderSize(state.reader.style.size, 1) });
$<HTMLSelectElement>('#reader-font').onchange = (e) => readerStyle({ font: (e.target as HTMLSelectElement).value as ReaderStyle['font'] });
$<HTMLSelectElement>('#reader-theme').onchange = (e) => readerStyle({ theme: (e.target as HTMLSelectElement).value as ReaderStyle['theme'] });
$('#bookmark-cancel').onclick = () => bookmarkDialog.close();
$('#bookmark-remove').onclick = () => {
  if (bookmarkMode && bookmarkMode.kind !== 'new-folder') send({ type: 'bookmark:remove', bookmarkId: bookmarkMode.id });
  bookmarkDialog.close();
};
$('#bookmark-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const title = $<HTMLInputElement>('#bookmark-title').value.trim();
  const folder = $<HTMLSelectElement>('#bookmark-folder').value || null;
  const m = bookmarkMode;
  if (!m || !title) return;
  if (m.kind === 'edit') {
    const url = normalizeUrl($<HTMLInputElement>('#bookmark-url').value);
    if (!url) return;
    send({ type: 'bookmark:update', bookmarkId: m.id, title, url, parentId: folder });
  } else if (m.kind === 'folder') {
    send({ type: 'bookmark:rename', bookmarkId: m.id, title });
  } else {
    send({ type: 'bookmark:add-folder', title, parentId: folder });
  }
  bookmarkDialog.close();
});
bookmarkDialog.addEventListener('close', () => { bookmarkMode = null; });

const initial = (b: { title: string; url: string }) => (b.title.trim()[0] ?? readableUrl(b.url)[0] ?? '?').toUpperCase();
const clearDrop = () => {
  for (const n of document.querySelectorAll('.drop-before, .drop-after, .drop-into')) n.classList.remove('drop-before', 'drop-after', 'drop-into');
};
let draggingBookmark: string | null = null;

/**
 * Arrastar e soltar entre favoritos (barra, gerenciador, página inicial): antes/depois
 * do alvo ou dentro (pasta, pelo meio). `horizontal` = barra/página inicial.
 */
function makeDraggable(node: HTMLElement, b: BookmarkInfo, dropEl: HTMLElement, horizontal: boolean): void {
  node.draggable = true;
  node.addEventListener('dragstart', (e) => {
    e.stopPropagation();
    draggingBookmark = b.id;
    node.classList.add('dragging');
    e.dataTransfer?.setData('text/plain', b.id);
  });
  node.addEventListener('dragend', () => { draggingBookmark = null; node.classList.remove('dragging'); clearDrop(); });
  const place = (e: DragEvent) => {
    const r = dropEl.getBoundingClientRect();
    return dropPlace(b.folder, horizontal ? (e.clientX - r.left) / r.width : (e.clientY - r.top) / r.height);
  };
  dropEl.addEventListener('dragover', (e) => {
    if (!draggingBookmark || !state) return;
    e.stopPropagation();
    if (!dropTarget(state.bookmarks, draggingBookmark, b.id, place(e))) return;
    e.preventDefault();
    clearDrop();
    dropEl.classList.add(`drop-${place(e)}`);
  });
  dropEl.addEventListener('drop', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const t = draggingBookmark && state ? dropTarget(state.bookmarks, draggingBookmark, b.id, place(e)) : null;
    if (t && draggingBookmark) send({ type: 'bookmark:move', bookmarkId: draggingBookmark, parentId: t.parentId, index: t.index });
    clearDrop();
  });
}

function bookmarkIcon(b: BookmarkInfo, cls: string): HTMLElement {
  const icon = el('span', { className: cls });
  if (b.folder) icon.textContent = '📁';
  else if (b.favicon) {
    const img = el('img', { src: b.favicon, alt: '' });
    img.onerror = () => { img.remove(); icon.textContent = initial(b); };
    icon.append(img);
  } else icon.textContent = initial(b);
  return icon;
}

const openBm = (b: BookmarkInfo, e: MouseEvent) => send({ type: 'bookmark:open', bookmarkId: b.id, newTab: e.ctrlKey || e.metaKey || e.button === 1 });

// --- barra de favoritos

let barKey = '';
/** Duas primeiras letras de uma pasta (Streaming → St). */
const folderMark = (title: string) => { const t = [...title.trim()]; return t.length ? (t[0].toUpperCase() + (t[1] ?? '')) : '··'; };
// ------------------------------------------------------------ grupos salvos (barra lateral)

let savedKey = '';
function renderSavedGroups(s: UiState): void {
  const key = JSON.stringify(s.savedGroups);
  if (key === savedKey) return;
  savedKey = key;
  $('#saved-groups').hidden = !s.savedGroups.length;
  $('#saved-group-items').replaceChildren(...s.savedGroups.map((g) => {
    const name = g.name || 'Grupo sem nome';
    const tabs = g.count === 1 ? '1 aba' : `${g.count} abas`;
    const btn = el('button', { type: 'button', className: `sg side-item${g.open ? ' open' : ''}`,
      title: g.open ? `${name} — aberto (clique para ir até ele)` : `${name} — ${tabs} (clique para abrir todas)` });
    btn.dataset.savedId = g.id;
    const mark = el('span', { className: 'mark', textContent: folderMark(name) });
    mark.style.background = g.color;
    btn.append(mark, el('span', { className: 'label', textContent: name }), el('span', { className: 'count', textContent: g.open ? 'aberto' : String(g.count) }));
    btn.onclick = () => send({ type: 'saved-group:open', savedId: g.id });
    btn.oncontextmenu = (e) => { e.preventDefault(); send({ type: 'saved-group:menu', savedId: g.id, x: e.clientX, y: e.clientY }); };
    return btn;
  }));
}

function renderBookmarkBar(s: UiState): void {
  const bar = $('#bookmark-bar');
  bar.hidden = !s.settings.bookmarkBar;
  if (bar.hidden) return;
  const key = JSON.stringify(s.bookmarks);
  if (key === barKey) return;
  barKey = key;
  const roots = childrenOf(s.bookmarks, null);
  const items = $('#bookmark-items');
  if (!roots.length) {
    items.replaceChildren(el('span', { className: 'empty', textContent: 'Seus favoritos aparecem aqui — clique na ☆ do campo de endereço.' }));
  } else {
    items.replaceChildren(...roots.map((b) => {
      const name = b.title || readableUrl(b.url);
      const btn = el('button', { type: 'button', className: 'bm side-item', title: b.folder ? `Pasta ${name}` : `${name}\n${b.url}` });
      btn.dataset.bookmarkId = b.id;
      const icon = b.folder ? el('span', { className: 'mark folder', textContent: folderMark(name) }) : bookmarkIcon(b, 'mark');
      btn.append(icon, el('span', { className: 't label', textContent: name }));
      if (b.folder) {
        btn.append(el('span', { className: 'more', textContent: '›' }));
        btn.onclick = () => openFolderMenu(b.id, btn);
      } else {
        btn.onclick = (e) => openBm(b, e);
        btn.onauxclick = (e) => { if (e.button === 1) { e.preventDefault(); openBm(b, e); } };
      }
      btn.oncontextmenu = (e) => { e.preventDefault(); e.stopPropagation(); send({ type: 'bookmark:context', bookmarkId: b.id, x: e.clientX, y: e.clientY }); };
      makeDraggable(btn, b, btn, false);
      return btn;
    }));
  }
}

/** Conteúdo de uma pasta num menu por cima da página, ao lado da barra lateral. */
function openFolderMenu(folderId: string, anchor: HTMLElement): void {
  if (!state) return;
  const folder = state.bookmarks.find((x) => x.id === folderId);
  if (!folder) return;
  const r = anchor.getBoundingClientRect();
  const side = $('#sidebar').getBoundingClientRect();
  send({ type: 'popover:show', menuId: `folder:${folderId}`, x: Math.round(side.right + 8), y: Math.max(0, Math.round(r.top - 8)), side: 'right', align: 'top',
    title: folder.title || 'Pasta', items: childrenOf(state.bookmarks, folderId).map((c) => {
      const name = c.title || readableUrl(c.url);
      return { id: c.id, label: c.folder ? `${name} ›` : name, tooltip: c.folder ? `Pasta ${name}` : c.url,
        icon: c.folder ? { kind: 'mark' as const, text: folderMark(name), color: '#8A8B91' }
          : c.favicon && /^(https?:|data:image\/)/i.test(c.favicon) ? { kind: 'img' as const, src: c.favicon } : { kind: 'mark' as const, text: initial(c), color: '#8A8B91' } };
    }) });
}

$('#bookmark-bar').addEventListener('contextmenu', (e) => {
  e.preventDefault();
  send({ type: 'bookmark:context', bookmarkId: null, x: e.clientX, y: e.clientY });
});
// Soltar na barra vazia (fora de um item): vai para o fim da barra.
$('#bookmark-bar').addEventListener('dragover', (e) => { if (draggingBookmark) e.preventDefault(); });
$('#bookmark-bar').addEventListener('drop', (e) => {
  e.preventDefault();
  if (draggingBookmark && state) {
    send({ type: 'bookmark:move', bookmarkId: draggingBookmark, parentId: null, index: childrenOf(state.bookmarks, null).length });
  }
  clearDrop();
});

// --- gerenciador (árvore)

const managerDialog = $<HTMLDialogElement>('#bookmarks-manager');
const collapsedFolders = new Set<string>();

function openBookmarkManager(): void {
  if (!state) return;
  for (const d of document.querySelectorAll<HTMLDialogElement>('dialog[open]')) d.close();
  renderBookmarkManager(state, true);
  managerDialog.showModal();
}

let managerKey = '';
/**
 * Só redesenha a árvore quando os favoritos mudam: o estado chega a toda hora (aba carregando…)
 * e trocar os botões entre apertar e soltar o mouse perdia o clique.
 */
function renderBookmarkManager(s: UiState, force = false): void {
  $<HTMLInputElement>('#bm-show-bar').checked = s.settings.bookmarkBar;
  const key = JSON.stringify(s.bookmarks);
  if (!force && key === managerKey) return;
  managerKey = key;
  const build = (parentId: string | null): HTMLElement[] => childrenOf(s.bookmarks, parentId).map((b) => {
    const li = el('li', { className: collapsedFolders.has(b.id) ? 'collapsed' : '' });
    li.setAttribute('role', 'treeitem');
    li.dataset.bookmarkId = b.id;
    const row = el('div', { className: 'row' });
    const toggle = el('button', { type: 'button', className: 'toggle', textContent: b.folder ? (collapsedFolders.has(b.id) ? '▸' : '▾') : '' });
    if (b.folder) toggle.onclick = () => { if (collapsedFolders.has(b.id)) collapsedFolders.delete(b.id); else collapsedFolders.add(b.id); renderBookmarkManager(state!, true); };
    const title = el('span', { className: 't', textContent: b.title || readableUrl(b.url) });
    if (!b.folder) title.ondblclick = () => openBm(b, new MouseEvent('click'));
    const act = (label: string, t: string, fn: () => void) => { const x = el('button', { type: 'button', className: 'icon-btn', textContent: label, title: t }); x.onclick = fn; return x; };
    row.append(toggle, bookmarkIcon(b, 'i'), title, el('span', { className: 'u', textContent: b.folder ? '' : readableUrl(b.url) }),
      ...(b.folder ? [act('＋', 'Nova subpasta', () => openNewFolderDialog(b.id))] : []),
      act('✎', b.folder ? 'Renomear' : 'Editar', () => openBookmarkDialog(b.id)),
      act('🗑', b.folder ? 'Excluir a pasta e o que tem dentro' : 'Excluir', () => send({ type: 'bookmark:remove', bookmarkId: b.id })));
    makeDraggable(li, b, row, false);
    li.append(row);
    if (b.folder) {
      const ul = el('ul', { role: 'group' } as Partial<HTMLUListElement>);
      ul.append(...build(b.id));
      li.append(ul);
    }
    return li;
  });
  const nodes = build(null);
  $('#bm-tree').replaceChildren(...(nodes.length ? nodes : [el('li', { className: 'empty', textContent: 'Nenhum favorito neste workspace ainda.' })]));
}
$('#bm-new-folder').onclick = () => openNewFolderDialog(null);
$<HTMLInputElement>('#bm-show-bar').onchange = (e) => send({ type: 'settings:bookmark-bar', show: (e.target as HTMLInputElement).checked });

// --- estrela e blocos da página inicial (só os favoritos soltos na barra)

let homeBookmarksKey = '';
function renderBookmarks(s: UiState): void {
  const tab = s.tabs.find((t) => t.id === s.activeTabId);
  const btn = $<HTMLButtonElement>('#bookmark-btn');
  btn.hidden = !tab || isHomeUrl(tab.url) || !/^(https?|file):/i.test(tab.url);
  btn.classList.toggle('on', Boolean(s.activeBookmarkId));
  btn.title = s.activeBookmarkId ? 'Editar o favorito (Ctrl+D)' : 'Adicionar aos favoritos (Ctrl+D)';
  if (bookmarkPending && s.activeBookmarkId) { bookmarkPending = false; openBookmarkDialog(s.activeBookmarkId); }
  renderSavedGroups(s);
  renderBookmarkBar(s);
  if (managerDialog.open) renderBookmarkManager(s);

  const key = JSON.stringify(s.bookmarks);
  if (key === homeBookmarksKey) return;
  homeBookmarksKey = key;
  $('#home-bookmarks').replaceChildren(...childrenOf(s.bookmarks, null).filter((b) => !b.folder).map((b) => {
    const li = el('li');
    li.dataset.bookmarkId = b.id;
    const a = el('a', { href: b.url, title: `${b.title}\n${b.url}` });
    a.draggable = false;
    a.append(bookmarkIcon(b, 'icon'), el('span', { className: 'name', textContent: b.title }));
    a.onclick = (e) => { e.preventDefault(); openBm(b, e); };
    a.onauxclick = (e) => { if (e.button === 1) { e.preventDefault(); openBm(b, e); } };
    a.oncontextmenu = (e) => { e.preventDefault(); openBookmarkDialog(b.id); };
    makeDraggable(li, b, li, true);
    li.append(a);
    return li;
  }));
}

// ------------------------------------------------------------ importar favoritos

const importDialog = $<HTMLDialogElement>('#import-dialog');

function openImport(): void {
  if (!state) return;
  $('#import-list').replaceChildren(el('li', { className: 'empty', textContent: 'Procurando navegadores…' }));
  $('#import-result').textContent = '';
  $<HTMLSelectElement>('#import-ws').replaceChildren(...state.workspaces.filter((w) => !w.temporary).map((w) =>
    el('option', { value: w.id, textContent: `${w.icon ? `${w.icon} ` : ''}${w.name}`, selected: w.id === state!.activeWorkspaceId })));
  send({ type: 'import:scan' });
  importDialog.showModal();
}

function renderImport(s: UiState): void {
  if (!importDialog.open || !s.importSources) return;
  $('#import-list').replaceChildren(...(s.importSources.length ? s.importSources.map((src) => {
    const li = el('li');
    const b = el('button', { type: 'button', textContent: 'Importar', disabled: src.count === 0 });
    b.dataset.sourceId = src.id;
    b.onclick = () => send({ type: 'import:bookmarks', sourceId: src.id, workspaceId: $<HTMLSelectElement>('#import-ws').value });
    li.append(el('span', { className: 't', textContent: src.label }),
      el('span', { className: 'n', textContent: src.count === 1 ? '1 favorito' : `${src.count} favoritos` }), b);
    return li;
  }) : [el('li', { className: 'empty', textContent: 'Nenhum navegador com favoritos encontrado neste computador.' })]));
  const r = s.importResult;
  const out = $('#import-result');
  out.className = r ? (r.error ? 'fail' : 'ok') : 'hint';
  out.textContent = !r ? '' : r.error ? r.error : `${r.count} favoritos importados do ${r.label}: estão na pasta "Importados do ${r.label}" da barra lateral.`;
}

// ------------------------------------------------------------ histórico (janela)

const historyDialog = $<HTMLDialogElement>('#history-dialog');
const historyQ = $<HTMLInputElement>('#history-q');

function openHistory(): void {
  for (const d of document.querySelectorAll<HTMLDialogElement>('dialog[open]')) d.close();
  historyQ.value = '';
  send({ type: 'history:view', open: true, query: '' });
  $('#history-list').replaceChildren();
  historyDialog.showModal();
  historyQ.focus();
}

function renderHistory(s: UiState): void {
  $('#history-btn').classList.toggle('on', historyDialog.open);
  if (!historyDialog.open || !s.historyView) return;
  const now = Date.now();
  const tab = s.tabs.find((t) => t.id === s.activeTabId);
  const onHome = Boolean(tab && isHomeUrl(tab.url) && !tab.live);
  const nodes: HTMLElement[] = [];
  // Abas abertas nos outros aparelhos (sincronização), antes do histórico deste computador.
  for (const d of s.historyView.devices) {
    const mins = Math.round((now - d.updatedAt) / 60_000);
    const ago = mins < 1 ? 'agora' : mins < 60 ? `há ${mins} min` : mins < 24 * 60 ? `há ${Math.round(mins / 60)} h` : dayLabel(d.updatedAt, now).toLowerCase();
    nodes.push(el('li', { className: 'day', textContent: `${d.kind === 'android' ? 'Celular' : 'Computador'} · ${d.name} · ${ago}` }));
    if (!d.tabs.length) nodes.push(el('li', { className: 'empty', textContent: 'Nenhuma aba aberta.' }));
    for (const t of d.tabs.slice(0, DEVICE_TABS_SHOWN)) {
      const li = el('li', { className: 'entry', title: t.url });
      const mark = el('span', { className: 'fav' });
      mark.style.background = siteColor(hostOf(t.url));
      li.append(el('span', { className: 'time' }), mark, el('span', { className: 't', textContent: t.title || readableUrl(t.url) }),
        el('span', { className: 'h', textContent: hostOf(t.url) }));
      li.onclick = () => { send({ type: 'tab:new', url: t.url }); historyDialog.close(); };
      nodes.push(li);
    }
    if (d.tabs.length > DEVICE_TABS_SHOWN) nodes.push(el('li', { className: 'empty', textContent: `e mais ${d.tabs.length - DEVICE_TABS_SHOWN} abas` }));
  }
  if (s.historyView.devices.length) nodes.push(el('li', { className: 'day', textContent: 'Neste computador' }));
  let day = '';
  for (const h of s.historyView.entries) {
    const d = dayLabel(h.lastVisit, now);
    if (d !== day) { day = d; nodes.push(el('li', { className: 'day', textContent: d })); }
    const li = el('li', { className: 'entry', title: h.url });
    li.dataset.url = h.url;
    const del = el('button', { type: 'button', className: 'icon-btn', title: 'Apagar do histórico' });
    del.innerHTML = '<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
    const mark = el('span', { className: 'fav' });
    mark.style.background = siteColor(hostOf(h.url));
    del.onclick = (e) => { e.stopPropagation(); send({ type: 'history:delete', url: h.url }); };
    li.append(el('span', { className: 'time', textContent: new Date(h.lastVisit).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) }),
      mark, el('span', { className: 't', textContent: h.title || readableUrl(h.url) }),
      el('span', { className: 'h', textContent: hostOf(h.url) }), del);
    li.onclick = (e) => {
      send(onHome && !(e.ctrlKey || e.metaKey) ? { type: 'tab:navigate', url: h.url } : { type: 'tab:new', url: h.url });
      historyDialog.close();
    };
    nodes.push(li);
  }
  $('#history-list').replaceChildren(...(nodes.length ? nodes
    : [el('li', { className: 'empty', textContent: s.historyView.query ? 'Nada encontrado.' : s.settings.historyOn ? 'Nenhuma página visitada ainda.' : 'O histórico está desligado (Configurações → Histórico).' })]));
}

const hostOf = (url: string) => { try { return new URL(url).host; } catch { return url; } };
/** Abas de cada aparelho mostradas no histórico (o resto vira "e mais N"). */
const DEVICE_TABS_SHOWN = 15;
/** Cor fixa por site (o quadradinho do histórico, como no visual): a mesma para o mesmo endereço. */
const SITE_COLORS = ['#E0742B', '#C9453A', '#D9A520', '#2E9E5B', '#2F6FEB', '#7C5CE0', '#1F9AA8', '#B84C8E'];
function siteColor(host: string): string {
  let h = 0;
  for (const c of host) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return SITE_COLORS[h % SITE_COLORS.length];
}
historyQ.addEventListener('input', () => send({ type: 'history:view', open: true, query: historyQ.value.slice(0, 500) }));
historyDialog.addEventListener('close', () => { send({ type: 'history:view', open: false, query: '' }); $('#history-btn').classList.remove('on'); });
$('#history-btn').onclick = () => (historyDialog.open ? historyDialog.close() : openHistory());
let clearArmed: ReturnType<typeof setTimeout> | null = null;
$('#history-clear-all').onclick = () => {
  const b = $('#history-clear-all');
  if (!clearArmed) { // dois cliques: não apaga tudo sem querer
    b.textContent = 'Clique de novo para confirmar';
    clearArmed = setTimeout(() => { clearArmed = null; b.textContent = 'Apagar todo o histórico'; }, 3000);
    return;
  }
  clearTimeout(clearArmed);
  clearArmed = null;
  b.textContent = 'Apagar todo o histórico';
  send({ type: 'history:clear' });
  send({ type: 'history:view', open: true, query: historyQ.value });
};

/** Texto de aviso no formato do visual: começo em negrito, resto apagado (sempre como texto, nunca HTML). */
function setRich(target: HTMLElement, strong: string, rest: string): void {
  target.replaceChildren(el('strong', { textContent: strong }), el('span', { className: 'muted', textContent: rest }));
}

function renderPermissionPrompt(s: UiState): void {
  const bar = $('#permission-bar');
  const p = s.permissionPrompt;
  bar.hidden = !p;
  if (!p) return;
  bar.dataset.promptId = p.id;
  const host = new URL(p.origin).host;
  const where = p.panelId ? ' (painel)' : '';
  setRich($('#permission-text'), `${host}${where}`, ` quer usar: ${p.kinds.map((k) => PERMISSION_LABELS[k]).join(', ')}`);
}

/** Select de 3 estados: herdar (mostrando o valor herdado) / bloquear / permitir. */
function renderSiteBar(s: UiState): void {
  const info = s.sitePermissions;
  const p = s.sitePrivacy;

  // Engrenagem: permissões do site (menu nativo, como o escudo).
  const gear = $('#site-btn');
  gear.hidden = !info;
  if (info) {
    gear.classList.toggle('custom', hasCustomPermissions(info));
    gear.title = `Permissões em ${new URL(info.origin).host}`;
  }

  // Chave do Bitwarden: logins para este site.
  const key = $('#key-btn');
  const vs = s.vaultSite;
  key.hidden = !vs;
  if (vs) {
    key.className = `field-btn ${vs.status}${vs.count ? ' has-logins' : ''}`;
    key.title = vs.status === 'locked' ? 'Bitwarden bloqueado — clique para desbloquear'
      : vs.count ? `${vs.count} login(s) para este site (Ctrl+Shift+L preenche)` : 'Nenhum login salvo para este site';
    const kc = $('#key-count');
    kc.hidden = vs.status !== 'unlocked' || vs.count === 0;
    kc.textContent = String(vs.count);
  }

  // Escudo na barra de endereço: estado da proteção no domínio + contador.
  const shield = $('#shield-btn');
  shield.hidden = !p;
  if (p) {
    shield.className = `field-btn ${shieldState(p)}`;
    shield.title = `Proteção em ${p.site}: ${p.tabPaused ? 'pausada nesta aba'
      : `anúncios ${p.toggles.ads ? 'bloqueados' : 'liberados'}, rastreadores ${p.toggles.trackers ? 'bloqueados' : 'liberados'}`}`;
  }
  const total = p ? p.blocked.ads + p.blocked.trackers : 0;
  const badge = $('#blocked-count');
  badge.hidden = !p || total === 0 || p.tabPaused;
  badge.textContent = total > 99 ? '99+' : String(total);
}

function renderSavePrompt(s: UiState): void {
  const bar = $('#save-bar');
  const p = s.savePrompt;
  bar.hidden = !p;
  if (!p) return;
  bar.dataset.promptId = p.id;
  const who = p.username ? `de <b></b> ` : '';
  const text = $('#save-text');
  text.innerHTML = p.mode === 'update' ? `Atualizar a senha ${who}em <span></span> no Bitwarden?`
    : p.mode === 'locked' ? `Desbloqueie o Bitwarden para salvar a senha ${who}em <span></span>.`
    : `Salvar a senha ${who}em <span></span> no Bitwarden?`;
  // Textos vindos de fora (usuário/site) entram como texto, nunca como HTML.
  const b = text.querySelector('b');
  if (b) b.textContent = p.username;
  text.querySelector('span')!.textContent = p.site;
  $('#save-yes').textContent = p.mode === 'update' ? 'Atualizar' : p.mode === 'locked' ? 'Desbloquear…' : 'Salvar';
}

// ------------------------------------------------------------ versão nova / novidades

const updateDialog = $<HTMLDialogElement>('#update-dialog');
let shownNotice = '';

/** Markdown das notas → elementos (só textContent; links abrem numa aba nova). */
function renderInline(xs: Inline[]): Node[] {
  return xs.map((x): Node => {
    switch (x.t) {
      case 'text': return document.createTextNode(x.text);
      case 'code': return el('code', { textContent: x.text });
      case 'strong': case 'em': { const e = el(x.t === 'strong' ? 'strong' : 'em'); e.append(...renderInline(x.children)); return e; }
      case 'link': {
        const a = el('a', { href: x.url, title: x.url });
        a.append(...renderInline(x.children));
        a.onclick = (e) => { e.preventDefault(); send({ type: 'tab:new', url: x.url }); updateDialog.close(); };
        return a;
      }
    }
  });
}

function renderNoteBlocks(blocks: NoteBlock[]): HTMLElement[] {
  return blocks.map((b): HTMLElement => {
    switch (b.type) {
      case 'heading': { const h = el(b.level <= 2 ? 'h3' : b.level === 3 ? 'h4' : 'h5'); h.append(...renderInline(b.inline)); return h; }
      case 'paragraph': { const p = el('p'); p.append(...renderInline(b.inline)); return p; }
      case 'rule': return el('hr');
      case 'code': { const pre = el('pre'); pre.append(el('code', { textContent: b.text })); return pre; }
      case 'quote': { const q = el('blockquote'); q.append(...renderNoteBlocks(b.blocks)); return q; }
      case 'list': {
        const l = b.ordered ? el('ol', { start: b.start }) : el('ul');
        for (const it of b.items) {
          const li = el('li');
          // Item de uma linha só: o texto direto no <li> (sem a margem do parágrafo).
          li.append(...(it.length === 1 && it[0].type === 'paragraph' ? renderInline(it[0].inline) : renderNoteBlocks(it)));
          l.append(li);
        }
        return l;
      }
      case 'table': {
        const wrap = el('div', { className: 'notes-table' });
        const t = el('table');
        const row = (cells: Inline[][], tag: 'th' | 'td') => {
          const tr = el('tr');
          cells.forEach((c, i) => { const cell = el(tag); if (b.align[i]) cell.style.textAlign = b.align[i]!; cell.append(...renderInline(c)); tr.append(cell); });
          return tr;
        };
        const thead = el('thead');
        thead.append(row(b.head, 'th'));
        const tbody = el('tbody');
        tbody.append(...b.rows.map((r) => row(r, 'td')));
        t.append(thead, tbody);
        wrap.append(t);
        return wrap;
      }
    }
  });
}

function renderUpdateNotice(s: UiState): void {
  const n = s.updateNotice;
  if (!n) { shownNotice = ''; if (updateDialog.open) updateDialog.close(); return; }
  const key = `${n.kind}:${n.version}`;
  if (key === shownNotice) return;
  shownNotice = key;
  const fresh = n.kind === 'available';
  $('#update-dialog-title').textContent = fresh ? `Apollo ${n.version} disponível` : `Novidades do Apollo ${n.version}`;
  const how = n.managedBy === 'aur' ? 'Atualize pelo seu gerenciador de pacotes (ex.: paru -Syu).'
    : n.canInstall ? 'A atualização baixa em segundo plano; suas abas voltam depois de reiniciar.' : 'Baixe a versão nova na página de lançamentos.';
  $('#update-dialog-sub').textContent = fresh
    ? `Você está na versão ${s.updateAbout.version}. ${how}`
    : 'O Apollo foi atualizado. O que mudou:';
  const nodes = renderNoteBlocks(n.notes);
  $('#update-notes').replaceChildren(...(nodes.length ? nodes : [el('p', { textContent: 'Veja as mudanças na página da versão.' })]));
  $('#update-skip').hidden = !fresh;
  $('#update-dismiss').textContent = fresh ? 'Depois' : 'Fechar';
  const go = $<HTMLButtonElement>('#update-go');
  go.hidden = !fresh || n.managedBy === 'aur'; // AUR: o gerenciador de pacotes atualiza
  go.textContent = n.canInstall ? 'Baixar e instalar' : 'Abrir a página de download';
  go.dataset.action = n.canInstall ? 'install' : 'page';
  for (const d of document.querySelectorAll<HTMLDialogElement>('dialog[open]')) if (d !== updateDialog) d.close();
  if (!updateDialog.open) updateDialog.showModal();
  (fresh ? go : $<HTMLButtonElement>('#update-dismiss')).focus(); // não a área das notas
}

$('#update-go').onclick = () => {
  if ($('#update-go').dataset.action === 'install') { updateDismissed = false; send({ type: 'update:download' }); send({ type: 'update:dismiss' }); }
  else send({ type: 'update:open-page' });
  updateDialog.close();
};
$('#update-skip').onclick = () => { send({ type: 'update:skip' }); updateDialog.close(); };
$('#update-dismiss').onclick = () => updateDialog.close();
// Fechar de qualquer jeito (Esc também) = "Depois".
updateDialog.addEventListener('close', () => { if (state?.updateNotice) send({ type: 'update:dismiss' }); });

function renderUpdate(s: UiState): void {
  const bar = $('#update-bar');
  const u = s.update;
  const primary = $<HTMLButtonElement>('#update-primary');
  // "Disponível" é mostrado na janela de versão nova (com as notas); a barra só acompanha
  // o download e o "reiniciar".
  if (!u || u.stage === 'available' || updateDismissed) { bar.hidden = true; return; }
  bar.hidden = false;
  primary.hidden = u.stage === 'downloading' || u.stage === 'error';
  primary.disabled = false;
  if (u.stage === 'downloading') {
    setRich($('#update-text'), 'Baixando atualização…', ` ${u.percent}%`);
  } else if (u.stage === 'downloaded') {
    setRich($('#update-text'), `Apollo ${u.version}`, ' está pronto. Suas abas serão restauradas.');
    primary.textContent = 'Reiniciar agora';
    primary.dataset.action = 'install';
  } else {
    $('#update-text').textContent = 'Não foi possível atualizar agora. Tentaremos de novo mais tarde.';
  }
}

// ------------------------------------------------------------ layout da página

// O main desenha a página da aba ativa por cima de #views; mandamos a posição exata.
const views = $('#views');
const sendBounds = () => {
  const r = views.getBoundingClientRect();
  send({ type: 'layout:bounds', x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) });
};
new ResizeObserver(sendBounds).observe(views);
window.addEventListener('resize', sendBounds);

// ------------------------------------------------------------ diálogo de workspace

const dialog = $<HTMLDialogElement>('#ws-dialog');
let editing: WorkspaceInfo | null = null;

const hibernateLabel = (m: number) => (m === -1 ? 'Ao sair da aba' : m === 0 ? 'Nunca' : m < 60 ? `${m} minutos` : m === 60 ? '1 hora' : `${m / 60} horas`);
$('#ws-hibernate').replaceChildren(...HIBERNATE_OPTIONS_MIN.map((m) => el('option', { value: String(m), textContent: hibernateLabel(m) })));
const hiddenLabel = (m: number | null) => (m === null ? 'Mesma regra de cima' : m === -1 ? 'Ao sair do workspace' : `Após ${hibernateLabel(m)}`);
$('#ws-hidden-hibernate').replaceChildren(...HIDDEN_HIBERNATE_OPTIONS_MIN.map((m) =>
  el('option', { value: m === null ? '' : String(m), textContent: hiddenLabel(m) })));

// --- ícone do workspace (emoji)

const WS_ICONS = ['🏠', '💼', '🎓', '🏦', '💻', '🎮', '🛒', '✈️', '🎵', '📚', '❤️', '⭐', '🔬', '🏥', '📷', '🧪', '☀️', '🐱', '⚽', '💰'];
const wsIconInput = $<HTMLInputElement>('#ws-icon');
function markIcon(): void {
  for (const b of document.querySelectorAll<HTMLButtonElement>('#ws-icon-grid button')) b.classList.toggle('selected', b.textContent === wsIconInput.value);
  renderWsPreview();
}
// Cores do visual (e o seletor do sistema para qualquer outra).
const WS_COLORS: [string, string][] = [['azul', '#2f6feb'], ['verde', '#2e9e5b'], ['laranja', '#e0742b'], ['roxo', '#7c5ce0'], ['vermelho', '#c9453a'], ['cinza', '#8a8b91']];
const wsColorInput = $<HTMLInputElement>('#ws-color');
function renderWsPreview(): void {
  const color = wsColorInput.value.toLowerCase();
  for (const b of document.querySelectorAll<HTMLButtonElement>('#ws-swatches button')) b.classList.toggle('selected', b.dataset.color === color);
  const p = $('#ws-preview');
  p.style.background = color;
  p.textContent = wsIconInput.value || ($<HTMLInputElement>('#ws-name').value.trim()[0] ?? '?').toUpperCase();
}
$('#ws-swatches').replaceChildren(...WS_COLORS.map(([name, hex]) => {
  const b = el('button', { type: 'button', className: 'swatch', title: name });
  b.setAttribute('aria-label', `Cor ${name}`);
  b.dataset.color = hex;
  b.style.background = hex;
  b.onclick = () => { wsColorInput.value = hex; renderWsPreview(); };
  return b;
}));
wsColorInput.addEventListener('input', renderWsPreview);
$('#ws-name').addEventListener('input', renderWsPreview);
$('#ws-icon-grid').replaceChildren(...WS_ICONS.map((icon) => {
  const b = el('button', { type: 'button', textContent: icon, title: icon });
  b.setAttribute('role', 'radio');
  b.onclick = () => { wsIconInput.value = icon; markIcon(); };
  return b;
}));
wsIconInput.addEventListener('input', markIcon);
$('#ws-icon-none').onclick = () => { wsIconInput.value = ''; markIcon(); };
/** Só o primeiro "caractere visível" (um emoji pode ter vários códigos). */
const firstGrapheme = (s: string) => {
  const first = [...new Intl.Segmenter('pt', { granularity: 'grapheme' }).segment(s.trim())][0]?.segment ?? '';
  return first && !/[<>&"'\s]/.test(first) ? first : '';
};

/** Padrão (o geral) / Bloquear / Permitir lado a lado; a escolha vale na hora. */
function triSeg(name: string, value: boolean | null, onChange: (v: boolean | null) => void): HTMLElement {
  const seg = el('span', { className: 'seg tri' });
  seg.setAttribute('role', 'radiogroup');
  seg.setAttribute('aria-label', name);
  const opts: [boolean | null, string][] = [[null, 'Padrão'], [true, 'Bloquear'], [false, 'Permitir']];
  const paint = (v: boolean | null) => {
    for (const [i, b] of [...seg.children].entries()) {
      const on = opts[i][0] === v;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', String(on));
    }
  };
  for (const [v, label] of opts) {
    const b = el('button', { type: 'button', textContent: label, title: v === null ? 'Segue a configuração geral' : label });
    b.setAttribute('role', 'radio');
    b.dataset.value = v === null ? '' : v ? '1' : '0';
    b.onclick = () => { paint(v); onChange(v); };
    seg.append(b);
  }
  paint(value);
  return seg;
}

function openWorkspaceDialog(ws: WorkspaceInfo | null = null): void {
  editing = ws;
  $('#ws-dialog-title').textContent = ws ? 'Editar workspace' : 'Novo workspace';
  $('#ws-dialog-sub').textContent = ws ? (ws.temporary ? 'Temporário: apagado ao fechar o Apollo' : 'Abas, logins e favoritos separados dos outros')
    : 'Abas, logins e favoritos separados dos outros';
  $('#ws-save').textContent = ws ? 'Salvar' : 'Criar';
  $<HTMLInputElement>('#ws-name').value = ws?.name ?? '';
  $<HTMLInputElement>('#ws-color').value = ws?.color ?? WS_COLORS[Math.floor(Math.random() * WS_COLORS.length)][1];
  $<HTMLInputElement>('#ws-home').value = ws && !isHomeUrl(ws.home) ? ws.home : '';
  wsIconInput.value = ws?.icon ?? '';
  markIcon();
  $<HTMLSelectElement>('#ws-hibernate').value = String(ws?.hibernateAfterMin ?? 30);
  const hidden = ws ? ws.hiddenHibernateMin : 10;
  $<HTMLSelectElement>('#ws-hidden-hibernate').value = hidden === null ? '' : String(hidden);
  // Temporário só se escolhe ao criar.
  $('#ws-temporary-row').hidden = Boolean(ws);
  $<HTMLInputElement>('#ws-temporary').checked = false;
  // Padrões de privacidade do workspace (só ao editar: o novo herda o global).
  $('#ws-privacy').replaceChildren(...(ws ? (Object.keys(PRIVACY_LABELS) as PrivacyFeature[]).map((feature) => {
    const row = el('div', { className: 'set-row' });
    const txt = el('span', { className: 'txt' });
    txt.append(el('span', { className: 'name', textContent: PRIVACY_LABELS[feature] }));
    row.append(txt, triSeg(PRIVACY_LABELS[feature], ws.privacy[feature], (enabled) =>
      send({ type: 'privacy:set', scope: 'workspace', workspaceId: ws.id, feature, enabled })));
    return row;
  }) : []));
  $('#ws-privacy').hidden = $('#ws-privacy-title').hidden = !ws;
  fillProxy(ws);
  $('#ws-delete').hidden = !ws || (state?.workspaces.length ?? 0) <= 1;
  dialog.showModal();
  $('#ws-name').focus();
}


// ------------------------------------------------------------ ler depois

const readingDialog = $<HTMLDialogElement>('#reading-dialog');
let readingKey = '';

/** "há 3 dias" (aproximado, como as listas de leitura costumam mostrar). */
function ago(ms: number): string {
  const min = Math.max(0, Math.round((Date.now() - ms) / 60_000));
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.round(h / 24);
  return d === 1 ? 'ontem' : `há ${d} dias`;
}

function renderReading(s: UiState): void {
  const tab = s.tabs.find((t) => t.id === s.activeTabId);
  const btn = $('#reading-btn');
  btn.hidden = !tab || !/^https?:/i.test(tab.url);
  btn.classList.toggle('on', s.readingSaved);
  btn.title = s.readingSaved ? 'Na lista "Ler depois" — clique para tirar' : 'Ler depois (guardar na lista de leitura)';
  const unread = s.readingList.filter((i) => i.readAt === null);
  const badge = $('#reading-unread');
  badge.hidden = !unread.length;
  badge.textContent = unread.length > 99 ? '99+' : String(unread.length);
  $('#reading-list-btn').classList.toggle('on', readingDialog.open);
  if (!readingDialog.open) return;
  const key = JSON.stringify(s.readingList);
  if (key === readingKey) return; // não redesenha à toa (não perde cliques)
  readingKey = key;
  const row = (i: (typeof s.readingList)[number]) => {
    const li = el('li', { className: 'item' });
    li.dataset.readingId = i.id;
    const open = el('button', { type: 'button', className: 'open', title: i.url });
    open.append(el('span', { className: 't', textContent: i.title }),
      el('span', { className: 'd', textContent: `${readableUrl(i.url)} · ${i.readAt ? `lido ${ago(i.readAt)}` : `guardado ${ago(i.addedAt)}`}${i.offlineAt ? ' · disponível offline' : ''}` }));
    open.onclick = () => { send({ type: 'reading:open', itemId: i.id }); readingDialog.close(); };
    const mark = el('button', { type: 'button', className: 'icon-btn mark', textContent: i.readAt ? '↺' : '✓',
      title: i.readAt ? 'Marcar como não lido' : 'Marcar como lido' });
    mark.onclick = () => send({ type: 'reading:mark', itemId: i.id, read: !i.readAt });
    const del = el('button', { type: 'button', className: 'icon-btn remove', textContent: '🗑', title: 'Tirar da lista' });
    del.onclick = () => send({ type: 'reading:remove', itemId: i.id });
    li.append(open);
    if (i.offlineAt) {
      const copy = el('button', { type: 'button', className: 'icon-btn copy', textContent: '⤓', title: 'Abrir a cópia salva (sem internet)' });
      copy.onclick = () => { send({ type: 'reading:open-offline', itemId: i.id }); readingDialog.close(); };
      li.append(copy);
    }
    li.append(mark, del);
    return li;
  };
  const read = s.readingList.filter((i) => i.readAt !== null);
  $('#reading-list').replaceChildren(...(unread.length ? unread.map(row)
    : [el('li', { className: 'empty', textContent: 'Nada para ler. Use o marcador na barra de endereço (ou "Ler depois" no botão direito de um link).' })]));
  $('#reading-read-box').hidden = !read.length;
  $('#reading-read-title').textContent = `Lidos (${read.length})`;
  $('#reading-read').replaceChildren(...read.map(row));
}
function openReadingList(): void {
  for (const d of document.querySelectorAll<HTMLDialogElement>('dialog[open]')) d.close();
  readingKey = '';
  readingDialog.showModal();
  if (state) renderReading(state);
}
$('#reading-btn').onclick = () => send({ type: 'reading:toggle' });
$('#reading-list-btn').onclick = () => (readingDialog.open ? readingDialog.close() : openReadingList());
readingDialog.addEventListener('close', () => $('#reading-list-btn').classList.remove('on'));

// ------------------------------------------------------------ tradução local

function renderTranslate(s: UiState): void {
  const t = s.translate;
  const btn = $('#translate-btn');
  btn.hidden = !t;
  if (!t) return;
  btn.classList.toggle('on', t.status === 'translated');
  btn.classList.toggle('busy', t.status === 'downloading' || t.status === 'translating');
  btn.classList.toggle('error', t.status === 'error');
  btn.title = t.status === 'translated' ? `Traduzida do ${t.fromName} — clique para ver o original`
    : t.status === 'downloading' ? `Baixando o modelo de tradução (${t.downloadMb} MB)…`
    : t.status === 'translating' ? 'Traduzindo…'
    : t.status === 'error' ? `${t.error ?? 'A tradução falhou.'} Clique para tentar de novo.`
    : `Traduzir do ${t.fromName} para o ${t.toName}${t.downloadMb ? ` (baixa ${t.downloadMb} MB na primeira vez)` : ''}`;
}
$('#translate-btn').onclick = () => {
  const t = state?.translate;
  if (!t || t.status === 'downloading' || t.status === 'translating') return;
  send(t.status === 'translated' ? { type: 'translate:restore' } : { type: 'translate:page' });
};
$<HTMLSelectElement>('#translate-to').onchange = (e) => send({ type: 'settings:translate-to', lang: (e.target as HTMLSelectElement).value });
$('#translate-delete').onclick = () => send({ type: 'translate:delete-models' });

// ------------------------------------------------------------ QR code do endereço

const qrDialog = $<HTMLDialogElement>('#qr-dialog');
function renderQr(s: UiState): void {
  if (!s.qr) { if (qrDialog.open) qrDialog.close(); return; }
  const src = `data:image/svg+xml;base64,${btoa(s.qr.svg)}`;
  if ($<HTMLImageElement>('#qr-img').src !== src) $<HTMLImageElement>('#qr-img').src = src;
  $('#qr-url').textContent = s.qr.url;
  if (!qrDialog.open) {
    for (const d of document.querySelectorAll<HTMLDialogElement>('dialog[open]')) d.close();
    qrDialog.showModal();
  }
}
qrDialog.addEventListener('close', () => { if (state?.qr) send({ type: 'qr:close' }); });
$('#qr-copy').onclick = () => { if (state?.qr) void navigator.clipboard.writeText(state.qr.url); };

// ------------------------------------------------------------ captura de página

const captureDialog = $<HTMLDialogElement>('#capture-dialog');
const captureImg = $<HTMLImageElement>('#capture-img');
const captureSel = $('#capture-sel');
/** Recorte em pixels da imagem (null = imagem inteira). */
let captureRect: CaptureRect | null = null;

/** "Área" (arrastar para recortar) ou "Parte visível": as duas usam a mesma captura da parte visível. */
let captureArea = true;
function clearCaptureSelection(): void {
  captureRect = null;
  captureSel.hidden = true;
}

function renderCapture(s: UiState): void {
  const c = s.capture;
  if (!c) {
    if (captureDialog.open) captureDialog.close();
    if (captureImg.getAttribute('src')) { captureImg.removeAttribute('src'); clearCaptureSelection(); }
    return;
  }
  const shown = c.mode === 'full' ? 'full' : captureArea ? 'area' : 'visible';
  for (const b of document.querySelectorAll<HTMLButtonElement>('#capture-dialog .seg button')) {
    b.classList.toggle('on', b.dataset.mode === shown);
    b.setAttribute('aria-checked', String(b.dataset.mode === shown));
    b.disabled = c.busy;
  }
  $('#capture-busy').hidden = !c.busy;
  $('#capture-notice').textContent = c.notice ?? (shown === 'area' && !captureRect && c.width ? 'Arraste na página para escolher a área.' : '');
  $('#capture-show').hidden = !c.savedPath;
  const ready = !c.busy && c.width > 0;
  for (const id of ['#capture-copy', '#capture-save', '#capture-ai']) $<HTMLButtonElement>(id).disabled = !ready;
  $('#capture-ai .lbl').textContent = 'Perguntar à IA';
  $('#capture-ai').title = captureRect ? 'Mandar a área escolhida para o painel de IA' : 'Mandar a captura para o painel de IA';
  if (!captureDialog.open) {
    for (const d of document.querySelectorAll<HTMLDialogElement>('dialog[open]')) d.close();
    // A captura fica exatamente no lugar da página (a interface continua em volta, como no visual).
    const r = $('#views').getBoundingClientRect();
    Object.assign($('#capture-stage').style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    captureImg.style.width = `${r.width}px`;
    const mid = `${r.left + r.width / 2}px`;
    Object.assign($('.capture-bar').style, { top: `${r.top + 24}px`, left: mid });
    Object.assign($('.capture-note').style, { top: `${r.top + 80}px`, left: mid });
    captureDialog.showModal();
  }
}

// Arrastar na imagem: recorte (coordenadas convertidas para os pixels da imagem).
let captureDrag: { x: number; y: number } | null = null;
const imgPoint = (e: PointerEvent) => {
  const r = captureImg.getBoundingClientRect();
  return { x: Math.min(Math.max(e.clientX - r.left, 0), r.width), y: Math.min(Math.max(e.clientY - r.top, 0), r.height) };
};
$('#capture-inner').addEventListener('pointerdown', (e) => {
  if (!captureImg.naturalWidth || state?.capture?.busy) return;
  e.preventDefault();
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  captureDrag = imgPoint(e);
  clearCaptureSelection();
});
$('#capture-inner').addEventListener('pointermove', (e) => {
  if (!captureDrag) return;
  const p = imgPoint(e);
  const x = Math.min(p.x, captureDrag.x), y = Math.min(p.y, captureDrag.y);
  const w = Math.abs(p.x - captureDrag.x), h = Math.abs(p.y - captureDrag.y);
  if (w < 4 || h < 4) { captureSel.hidden = true; captureRect = null; return; }
  Object.assign(captureSel.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
  captureSel.hidden = false;
  const k = captureImg.naturalWidth / captureImg.getBoundingClientRect().width;
  captureRect = { x: Math.round(x * k), y: Math.round(y * k), width: Math.round(w * k), height: Math.round(h * k) };
  $('#capture-size').textContent = `${captureRect.width} × ${captureRect.height}`;
  captureArea = true;
});
const endCaptureDrag = () => { captureDrag = null; if (state) renderCapture(state); };
$('#capture-inner').addEventListener('pointerup', endCaptureDrag);
$('#capture-inner').addEventListener('pointercancel', endCaptureDrag);
for (const b of document.querySelectorAll<HTMLButtonElement>('#capture-dialog .seg button')) {
  b.onclick = () => {
    clearCaptureSelection();
    captureArea = b.dataset.mode === 'area';
    const mode = b.dataset.mode === 'full' ? 'full' : 'visible';
    if (state?.capture?.mode === mode) renderCapture(state);
    else send({ type: 'capture:mode', mode });
  };
}
$('#capture-copy').onclick = () => send({ type: 'capture:copy', rect: captureRect });
$('#capture-save').onclick = () => send({ type: 'capture:save', rect: captureRect });
$('#capture-ai').onclick = () => send({ type: 'capture:ai', rect: captureRect });
$('#capture-show').onclick = () => send({ type: 'capture:show-file' });
$('#capture-close').onclick = () => captureDialog.close();
captureDialog.addEventListener('close', () => { captureArea = true; if (state?.capture) send({ type: 'capture:close' }); });

// ------------------------------------------------------------ IA (configurações: chaves de API)

const aiRows = new Map<string, HTMLElement>();
const ALL_ASSISTANTS = Object.keys(AI_ASSISTANT_NAMES) as AiAssistant[];
let aiAssistantsKey = '';
function renderAiAssistants(s: UiState): void {
  const on = s.ai.assistants.map((a) => a.id);
  const key = on.join(',');
  if (key === aiAssistantsKey) return;
  aiAssistantsKey = key;
  const order = [...on, ...ALL_ASSISTANTS.filter((a) => !on.includes(a))];
  const save = (list: AiAssistant[]) => { if (list.length) send({ type: 'settings:ai-assistants', assistants: list }); };
  $('#ai-assistants').replaceChildren(...order.map((id) => {
    const row = el('div', { className: 'settings-row ai-assistant' });
    row.dataset.assistant = id;
    const box = el('input', { type: 'checkbox', checked: on.includes(id) });
    box.disabled = on.length === 1 && on[0] === id; // pelo menos um
    box.onchange = () => save(box.checked ? [...on, id] : on.filter((x) => x !== id));
    const label = el('label', { className: 'remember' });
    label.append(box, ` ${AI_ASSISTANT_NAMES[id]}${id === 'api' ? ' (conversa no Apollo)' : ''}`);
    const i = on.indexOf(id);
    const up = el('button', { type: 'button', className: 'icon-btn', textContent: '↑', title: 'Subir' });
    const down = el('button', { type: 'button', className: 'icon-btn', textContent: '↓', title: 'Descer' });
    up.disabled = i <= 0;
    down.disabled = i < 0 || i >= on.length - 1;
    const move = (d: number) => { const l = [...on]; [l[i], l[i + d]] = [l[i + d], l[i]]; save(l); };
    up.onclick = () => move(-1);
    down.onclick = () => move(1);
    row.append(label, el('span', { className: 'spacer' }), up, down);
    return row;
  }));
}

function renderAiSettings(s: UiState): void {
  renderAiAssistants(s);
  $('#ai-no-keyring').hidden = s.settings.ai.keyring;
  reconcile($('#ai-providers'), aiRows, s.settings.ai.providers, (p) => p.id, (p) => {
    const row = el('div', { className: 'ai-provider' });
    const info = AI_PROVIDERS.find((x) => x.id === p.id)!;
    const name = el('div', { className: 'name', textContent: p.name });
    const link = el('a', { href: '#', textContent: 'Criar uma chave' });
    link.onclick = (e) => { e.preventDefault(); send({ type: 'tab:new', url: info.keyUrl }); };
    const input = el('input', { type: 'password', placeholder: `Chave de API (${info.keyHint})`, autocomplete: 'off', spellcheck: false });
    const save = el('button', { type: 'button', textContent: 'Salvar e testar' });
    const remove = el('button', { type: 'button', textContent: 'Remover' });
    save.onclick = () => { if (input.value.trim()) { send({ type: 'ai:set-key', provider: p.id, key: input.value.trim() }); input.value = ''; } };
    input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); save.click(); } };
    remove.onclick = () => send({ type: 'ai:set-key', provider: p.id, key: null });
    const r = el('div', { className: 'row' });
    r.append(input, save, remove);
    row.append(name, link, el('div', { className: 'status' }), r);
    return row;
  }, (row, p) => {
    const status = row.querySelector<HTMLElement>('.status')!;
    status.textContent = p.checking ? 'Verificando a chave…' : p.error ? p.error
      : p.hasKey ? `Conectado · ${p.models} modelo${p.models === 1 ? '' : 's'}` : 'Sem chave';
    status.className = `status${p.error ? ' error' : p.hasKey && !p.checking ? ' ok' : ''}`;
    row.querySelector<HTMLButtonElement>('button:last-child')!.hidden = !p.hasKey;
    row.querySelector<HTMLInputElement>('input')!.placeholder = p.hasKey ? 'Chave salva (cole outra para trocar)' : `Chave de API (${AI_PROVIDERS.find((x) => x.id === p.id)!.keyHint})`;
  });
}

// --- proxy do workspace (só ao editar)

const proxyScheme = $<HTMLSelectElement>('#ws-proxy-scheme');
const proxyField = (id: string) => $<HTMLInputElement>(`#ws-proxy-${id}`);

/**
 * Resultado do teste de proxy já mostrado (null = nenhum teste pedido neste formulário).
 * Regressão: o resultado de um teste antigo voltava a cada atualização do estado e cobria
 * mensagens mais novas (ex.: "informe a porta"), inclusive ao reabrir o formulário.
 */
let shownProxyTest: string | null = null;

function fillProxy(ws: WorkspaceInfo | null): void {
  shownProxyTest = null;
  $('#ws-proxy').hidden = $('#ws-proxy-title').hidden = !ws;
  const p = ws?.proxy ?? null;
  proxyScheme.value = p?.scheme ?? '';
  proxyField('host').value = p?.host ?? '';
  proxyField('port').value = p && p.port ? String(p.port) : '';
  proxyField('user').value = p?.username ?? '';
  proxyField('pass').value = '';
  proxyField('pass').placeholder = p?.hasPassword ? 'Senha guardada (vazio = manter)' : 'Senha';
  proxyField('bypass').value = p?.bypass ?? '';
  showProxyFields();
  setProxyResult('', '');
}
function showProxyFields(): void {
  $('#ws-proxy-fields').hidden = proxyScheme.value === '' || proxyScheme.value === 'direct';
}
proxyScheme.addEventListener('change', showProxyFields);
function setProxyResult(text: string, kind: '' | 'ok' | 'error'): void {
  const r = $('#ws-proxy-result');
  r.textContent = text;
  r.className = `hint ${kind}`;
}

/** O que está no formulário → comando (ou uma mensagem do que falta). */
function proxyCommand(ws: WorkspaceInfo): UiCommand | string {
  const scheme = proxyScheme.value;
  if (!scheme) return { type: 'workspace:proxy', workspaceId: ws.id, proxy: null };
  const host = proxyField('host').value.trim();
  const port = Number(proxyField('port').value);
  if (scheme !== 'direct' && (!host || !Number.isInteger(port) || port < 1 || port > 65535)) return 'Informe o servidor e a porta (1 a 65535) do proxy.';
  const username = proxyField('user').value.trim();
  const pass = proxyField('pass').value;
  // Senha: vazia mantém a guardada (se o usuário não mudou); sem usuário, sem senha.
  const password = !username ? null : pass ? pass : ws.proxy?.hasPassword && ws.proxy.username === username ? undefined : null;
  return { type: 'workspace:proxy', workspaceId: ws.id,
    proxy: { scheme: scheme as ProxyScheme, host, port: scheme === 'direct' ? 0 : port, bypass: proxyField('bypass').value.trim(), username },
    ...(password !== undefined ? { password } : {}) };
}
const proxyChanged = (ws: WorkspaceInfo, cmd: UiCommand) => cmd.type === 'workspace:proxy'
  && (JSON.stringify(cmd.proxy) !== JSON.stringify(ws.proxy ? { scheme: ws.proxy.scheme, host: ws.proxy.host, port: ws.proxy.port,
    bypass: ws.proxy.bypass, username: ws.proxy.username } : null) || 'password' in cmd);

$('#ws-proxy-test').onclick = () => {
  if (!editing) return;
  const cmd = proxyCommand(editing);
  if (typeof cmd === 'string') { setProxyResult(cmd, 'error'); return; }
  send(cmd);
  proxyField('pass').value = '';
  send({ type: 'workspace:proxy-test', workspaceId: editing.id });
  shownProxyTest = '';
  setProxyResult('Testando…', '');
};

function renderProxyTest(s: UiState): void {
  const t = s.proxyTest;
  if (!dialog.open || !editing || !t || t.workspaceId !== editing.id || shownProxyTest === null) return;
  const key = JSON.stringify(t);
  if (key === shownProxyTest) return; // já mostrado: não cobre mensagens mais novas
  shownProxyTest = key;
  if (t.status === 'testing') setProxyResult('Testando…', '');
  else if (t.status === 'ok') setProxyResult(`Funcionando: os sites veem o IP ${t.ip ?? '?'}${t.country ? ` (${t.country})` : ''}.`, 'ok');
  else setProxyResult(t.error ?? 'Falhou.', 'error');
}

$('#ws-form').addEventListener('submit', (e) => {
  // Proxy inválido: não fecha o diálogo, mostra o que falta.
  if (editing && !$('#ws-proxy').hidden) {
    const cmd = proxyCommand(editing);
    if (typeof cmd === 'string') { e.preventDefault(); setProxyResult(cmd, 'error'); return; }
    if (proxyChanged(editing, cmd)) send(cmd);
  }
  const name = $<HTMLInputElement>('#ws-name').value.trim();
  const color = $<HTMLInputElement>('#ws-color').value;
  const home = normalizeUrl($<HTMLInputElement>('#ws-home').value) ?? '';
  const hibernateAfterMin = Number($<HTMLSelectElement>('#ws-hibernate').value);
  const hiddenRaw = $<HTMLSelectElement>('#ws-hidden-hibernate').value;
  const hiddenHibernateMin = hiddenRaw === '' ? null : Number(hiddenRaw);
  const icon = firstGrapheme(wsIconInput.value) || null;
  if (!name) return;
  if (editing) send({ type: 'workspace:update', workspaceId: editing.id, name, color, home, hibernateAfterMin, hiddenHibernateMin, icon });
  else send({ type: 'workspace:create', name, color, home, hibernateAfterMin, hiddenHibernateMin, temporary: $<HTMLInputElement>('#ws-temporary').checked, icon });
});

$('#ws-cancel').onclick = () => dialog.close();

$('#ws-delete').onclick = () => {
  const btn = $<HTMLButtonElement>('#ws-delete');
  if (!editing) return;
  // Confirmação em dois cliques (window.confirm não é confiável no Electron).
  if (btn.dataset.armed !== '1') {
    btn.dataset.armed = '1';
    btn.textContent = 'Clique de novo para confirmar (apaga logins)';
    setTimeout(() => { btn.dataset.armed = ''; btn.textContent = 'Excluir workspace'; }, 4000);
    return;
  }
  btn.dataset.armed = '';
  btn.textContent = 'Excluir workspace';
  send({ type: 'workspace:delete', workspaceId: editing.id });
  dialog.close();
};

// ------------------------------------------------------------ configurações

const settingsPage = $('#settings-page');
type SettingsSection = 'appearance' | 'privacy' | 'dns' | 'history' | 'downloads' | 'bookmarks' | 'media' | 'gestures' | 'focus' | 'languages' | 'sync' | 'vault' | 'ai' | 'modules' | 'about';
const SETTINGS_SECTIONS: SettingsSection[] = ['appearance', 'privacy', 'dns', 'history', 'downloads', 'bookmarks', 'media', 'gestures', 'focus', 'languages', 'sync', 'vault', 'ai', 'modules', 'about'];
let settingsSection: SettingsSection = 'privacy';
/** Aba ativa quando a página abriu: trocar de aba fecha as configurações. */
let settingsTabId: string | null = null;
const settingsOpen = () => !settingsPage.hidden;

// ------------------------------------------------------------ aparência (tema)

const THEME_MODES: { id: ThemeMode; label: string }[] = [
  { id: 'system', label: 'Sistema' }, { id: 'light', label: 'Claro' }, { id: 'dark', label: 'Escuro' }, { id: 'custom', label: 'Personalizado' },
];
let appliedPalette = '';
/** Cores do tema personalizado direto no :root da interface (o claro/escuro vem do Electron). */
function applyTheme(a: Appearance): void {
  const p = customPalette(a);
  const key = JSON.stringify(p);
  if (key === appliedPalette) return;
  const root = document.documentElement.style;
  for (const k of Object.keys(JSON.parse(appliedPalette || '{}') ?? {})) root.removeProperty(k);
  for (const [k, v] of Object.entries(p ?? {})) root.setProperty(k, v);
  appliedPalette = key;
}

/** Miniatura do tema: barra lateral, barra de cima e um botão na cor de destaque. */
function themeThumb(mode: ThemeMode, a: Appearance): HTMLElement {
  const light = { bg: '#f4f4f2', side: '#ededea', panel: '#fbfbfa', page: '#ffffff', accent: '#2f6feb', line: '#e2e2df' };
  const dark = { bg: '#1b1c1f', side: '#202125', panel: '#26272b', page: '#1e1f22', accent: '#4c86f5', line: '#3a3b41' };
  const custom = customPalette({ ...a, theme: 'custom' })!;
  const pal = (m: ThemeMode) => (m === 'light' ? light : m === 'dark' ? dark
    : { bg: custom['--bg'], side: custom['--side'], panel: custom['--panel'], page: custom['--page'], accent: custom['--accent'], line: custom['--line'] });
  const half = (m: ThemeMode) => {
    const c = pal(m);
    const w = el('span', { className: 'thumb-win' });
    w.style.background = c.bg;
    w.style.borderColor = c.line;
    const side = el('span', { className: 'thumb-side' }); side.style.background = c.side;
    const top = el('span', { className: 'thumb-top' }); top.style.background = c.panel;
    const page = el('span', { className: 'thumb-page' }); page.style.background = c.page;
    const dot = el('span', { className: 'thumb-dot' }); dot.style.background = c.accent;
    page.append(dot);
    w.append(side, top, page);
    return w;
  };
  const box = el('span', { className: 'thumb' });
  if (mode === 'system') {
    const l = half('light'), d = half('dark');
    l.classList.add('left'); d.classList.add('right');
    box.append(l, d);
  } else box.append(half(mode));
  return box;
}

let themeKey = '';
function renderAppearance(s: UiState): void {
  const a = s.settings.appearance;
  const key = JSON.stringify(a);
  if (key === themeKey) return;
  themeKey = key;
  $('#theme-modes').replaceChildren(...THEME_MODES.map(({ id, label }) => {
    const b = el('button', { type: 'button', className: `theme-card${a.theme === id ? ' on' : ''}` });
    b.dataset.theme = id;
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(a.theme === id));
    b.append(themeThumb(id, a), el('span', { className: 'theme-name', textContent: label }));
    b.onclick = () => setAppearance({ ...a, theme: id });
    return b;
  }));
  $('#theme-custom').hidden = a.theme !== 'custom';
  for (const b of document.querySelectorAll<HTMLElement>('#theme-base button')) {
    const on = b.dataset.base === a.custom.base;
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', String(on));
  }
  const swatches = (host: string, presets: readonly string[], value: string, set: (c: string) => Appearance) => {
    const items: HTMLElement[] = presets.map((c) => {
      const sw = el('button', { type: 'button', className: `theme-sw${c === value ? ' on' : ''}`, title: c });
      sw.style.background = c;
      sw.dataset.color = c;
      sw.onclick = () => setAppearance(set(c));
      return sw;
    });
    // Qualquer outra cor: o seletor do sistema.
    const pick = el('input', { type: 'color', className: `theme-pick${presets.includes(value) ? '' : ' on'}`, title: 'Outra cor', value });
    pick.onchange = () => setAppearance(set(pick.value));
    $(host).replaceChildren(...items, pick);
  };
  swatches('#theme-accent', ACCENT_PRESETS, a.custom.accent, (c) => ({ ...a, custom: { ...a.custom, accent: c } }));
  swatches('#theme-tint', TINT_PRESETS, a.custom.tint, (c) => ({ ...a, custom: { ...a.custom, tint: c } }));
}
for (const b of document.querySelectorAll<HTMLElement>('#theme-base button')) {
  b.onclick = () => {
    const a = state?.settings.appearance;
    if (a) setAppearance({ ...a, custom: { ...a.custom, base: b.dataset.base === 'dark' ? 'dark' : 'light' } });
  };
}
function setAppearance(a: Appearance): void {
  applyTheme(a); // na hora, sem esperar o estado voltar
  send({ type: 'settings:appearance', appearance: a });
}

function showSettingsSection(section: SettingsSection): void {
  settingsSection = section;
  try { localStorage.setItem('settings-section', section); } catch { /* sem armazenamento: tudo bem */ }
  for (const b of document.querySelectorAll<HTMLElement>('#settings-nav button')) b.classList.toggle('active', b.dataset.section === section);
  for (const d of document.querySelectorAll<HTMLElement>('.settings-section')) d.hidden = d.dataset.section !== section;
  if (section === 'modules') showModulesView(false);
  $('#settings-body').scrollTop = 0;
  if (state) { renderSettings(state); renderModules(state); }
}

function openSettings(section?: SettingsSection): void {
  if (!state) return;
  for (const d of document.querySelectorAll<HTMLDialogElement>('dialog[open]')) d.close();
  $<HTMLSelectElement>('#dns-mode').value = state.settings.dns.mode;
  $<HTMLInputElement>('#dns-url').value = state.settings.dns.dohUrl ?? '';
  let saved: string | null = null;
  try { saved = localStorage.getItem('settings-section'); } catch { /* sem armazenamento */ }
  settingsTabId = state.activeTabId;
  settingsPage.hidden = false;
  syncOverlay();
  showSettingsSection(section ?? (SETTINGS_SECTIONS.includes(saved as SettingsSection) ? saved as SettingsSection : 'privacy'));
  $<HTMLElement>(`#settings-nav button[data-section="${settingsSection}"]`).focus();
}

function closeSettings(): void {
  if (!settingsOpen()) return;
  settingsPage.hidden = true;
  syncOverlay();
  send({ type: 'tab:focus' });
}

for (const b of document.querySelectorAll<HTMLElement>('#settings-nav button')) {
  b.onclick = () => showSettingsSection(b.dataset.section as SettingsSection);
}
$('#settings-close').onclick = closeSettings;
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && settingsOpen() && !document.querySelector('dialog[open]')) { e.preventDefault(); closeSettings(); }
});
$('#settings-open-history').onclick = () => openHistory();
$('#settings-manage-bookmarks').onclick = () => openBookmarkManager();
$('#settings-import-bookmarks').onclick = () => openImport();
$('#settings-open-vault').onclick = () => openVault();

/** Configurações → Aplicativos: abrir ou remover cada site instalado. */
function renderWebApps(s: UiState): void {
  const key = JSON.stringify(s.webApps) + s.workspaces.map((w) => w.name).join();
  const ul = $('#apps-list');
  if (ul.dataset.key === key) return;
  ul.dataset.key = key;
  $('#apps-empty').hidden = s.webApps.length > 0;
  ul.replaceChildren(...s.webApps.map((a) => {
    const li = el('li');
    const what = el('span', { className: 'what' });
    const ws = s.workspaces.find((w) => w.id === a.workspaceId)?.name ?? '';
    what.append(el('strong', { textContent: a.name }), el('span', { className: 'muted', textContent: [readableUrl(a.url), ws].filter(Boolean).join(' · ') }));
    const open = el('button', { type: 'button', textContent: 'Abrir' });
    open.onclick = () => send({ type: 'app:open', appId: a.id });
    const remove = el('button', { type: 'button', textContent: 'Remover', className: 'danger' });
    remove.onclick = () => send({ type: 'app:remove', appId: a.id });
    li.append(what, open, remove);
    return li;
  }));
}

// ------------------------------------------------------------ prévia de link
// O estado diz se há prévia; a moldura é este diálogo e o miolo (#preview-frame) é onde o
// processo principal desenha a página da prévia.
const previewDialog = $<HTMLDialogElement>('#preview-dialog');
const sendPreviewBounds = () => {
  if (!previewDialog.open) return;
  const r = $('#preview-frame').getBoundingClientRect();
  send({ type: 'preview:bounds', x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) });
};
new ResizeObserver(sendPreviewBounds).observe($('#preview-frame'));
previewDialog.addEventListener('close', () => { if (state?.preview) send({ type: 'preview:close' }); });
$('#preview-close').onclick = () => previewDialog.close();
$('#preview-tab').onclick = () => send({ type: 'preview:open-tab' });

function renderPreview(s: UiState): void {
  const p = s.preview;
  if (!p) { if (previewDialog.open) previewDialog.close(); return; }
  $('#preview-title').textContent = p.title || (p.loading ? 'Carregando…' : readableUrl(p.url));
  $('#preview-url').textContent = readableUrl(p.url);
  if (!previewDialog.open) {
    previewDialog.showModal();
    $('#preview-tab').focus();
    // Depois da animação de abrir (o tamanho final), e de novo por garantia.
    requestAnimationFrame(sendPreviewBounds);
    setTimeout(sendPreviewBounds, 250);
  }
}
$('#health-run').onclick = () => send({ type: 'vault:health', online: $<HTMLInputElement>('#health-online').checked });

/** Saúde das senhas: grupos (vazadas, repetidas, fracas) com o login e "Abrir o site" para trocar a senha. */
function renderPasswordHealth(s: UiState): void {
  const unlocked = s.vault.status === 'unlocked';
  const r = s.passwordHealth;
  const run = $<HTMLButtonElement>('#health-run');
  run.disabled = !unlocked || r?.status === 'checking';
  run.textContent = r?.status === 'done' ? 'Verificar de novo' : 'Verificar senhas';
  const status = $('#health-status');
  const out = $('#health-result');
  if (!unlocked) { status.textContent = 'Desbloqueie o Bitwarden para verificar.'; out.replaceChildren(); return; }
  if (!r) { status.textContent = ''; out.replaceChildren(); return; }
  if (r.status === 'checking') {
    status.textContent = r.progress?.total ? `Procurando em vazamentos… ${r.progress.done} de ${r.progress.total}` : 'Verificando…';
    return;
  }
  if (r.status === 'error') { status.textContent = 'Não foi possível verificar agora.'; return; }
  const problems = r.breached.length + r.reused.length + r.weak.length;
  status.textContent = `${r.total} ${r.total === 1 ? 'senha conferida' : 'senhas conferidas'}${r.breachCheck === 'error' ? ' (sem conexão com o serviço de vazamentos)' : ''}.`;
  const key = JSON.stringify(r);
  if (out.dataset.key === key) return; // não redesenha (nem perde a rolagem) sem mudança
  out.dataset.key = key;
  const row = (i: PasswordHealthItem, extra = '') => {
    const li = el('li');
    const text = el('span', { className: 'what' });
    text.append(el('strong', { textContent: i.name }), el('span', { className: 'muted', textContent: [i.username, extra].filter(Boolean).join(' · ') }));
    li.append(text);
    if (i.url) {
      const open = el('button', { type: 'button', textContent: 'Abrir o site' });
      open.onclick = () => send({ type: 'tab:new', url: i.url! });
      li.append(open);
    }
    return li;
  };
  const group = (title: string, hint: string, items: HTMLElement[]) => {
    if (!items.length) return [];
    const ul = el('ul', { className: 'health-list' });
    ul.append(...items);
    return [el('h4', { textContent: title }), el('p', { className: 'hint', textContent: hint }), ul];
  };
  out.replaceChildren(
    ...(problems === 0 ? [el('p', { className: 'health-ok', textContent: r.breachCheck === 'done' ? 'Tudo certo: nenhuma senha vazada, repetida ou fraca.' : 'Nenhuma senha repetida ou fraca.' })] : []),
    ...group(`Vazadas (${r.breached.length})`, 'Apareceram em vazamentos de dados: troque-as primeiro, em cada site.',
      r.breached.map((i) => row(i, `${i.count.toLocaleString('pt-BR')} ${i.count === 1 ? 'vez' : 'vezes'} em vazamentos`))),
    ...group(`Repetidas (${r.reused.reduce((n, g) => n + g.length, 0)})`, 'A mesma senha em mais de um login: se um site vazar, os outros ficam expostos.',
      r.reused.flatMap((g, gi) => g.map((i) => row(i, `grupo ${gi + 1} (${g.length} logins)`)))),
    ...group(`Fracas (${r.weak.length})`, 'Curtas, comuns ou fáceis de adivinhar. O gerador da chave na barra de endereço cria senhas fortes.',
      r.weak.map((i) => row(i))),
  );
}
// Modo foco: o formulário só é redesenhado ao abrir a seção (não apaga o que está sendo digitado).
const DAY_NAMES = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
$('#focus-days').replaceChildren(...DAY_NAMES.map((d, i) => {
  const l = el('label');
  const c = el('input', { type: 'checkbox' });
  c.dataset.day = String(i);
  l.append(c, d);
  return l;
}));
let focusFormKey = '';
function fillFocusForm(s: UiState): void {
  const f = s.settings.focus;
  const key = JSON.stringify([f, s.workspaces.map((w) => [w.id, w.name])]);
  if (key === focusFormKey) return;
  focusFormKey = key;
  $<HTMLTextAreaElement>('#focus-sites').value = f.sites.join('\n');
  $<HTMLInputElement>('#focus-schedule-on').checked = f.schedule !== null;
  const days = f.schedule?.days ?? [1, 2, 3, 4, 5];
  for (const c of document.querySelectorAll<HTMLInputElement>('#focus-days input')) c.checked = days.includes(Number(c.dataset.day));
  $<HTMLInputElement>('#focus-start').value = f.schedule?.start ?? '08:00';
  $<HTMLInputElement>('#focus-end').value = f.schedule?.end ?? '12:00';
  $('#focus-workspaces').replaceChildren(...s.workspaces.filter((w) => !w.temporary).map((w) => {
    const l = el('label');
    const c = el('input', { type: 'checkbox' });
    c.dataset.ws = w.id;
    c.checked = f.workspaces === null || f.workspaces.includes(w.id);
    l.append(c, w.name);
    return l;
  }));
}
$('.settings-section[data-section="focus"]').addEventListener('input', () => { $('#focus-saved').textContent = ''; });
$('#focus-save').onclick = () => {
  const lines = $<HTMLTextAreaElement>('#focus-sites').value.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const days = [...document.querySelectorAll<HTMLInputElement>('#focus-days input')].filter((c) => c.checked).map((c) => Number(c.dataset.day));
  const ws = [...document.querySelectorAll<HTMLInputElement>('#focus-workspaces input')];
  const schedule = $<HTMLInputElement>('#focus-schedule-on').checked && days.length
    ? { days, start: $<HTMLInputElement>('#focus-start').value, end: $<HTMLInputElement>('#focus-end').value } : null;
  focusFormKey = '';
  send({ type: 'settings:focus', settings: { sites: lines, schedule, workspaces: ws.every((c) => c.checked) ? null : ws.filter((c) => c.checked).map((c) => c.dataset.ws!) } });
  $('#focus-saved').textContent = 'Salvo.';
};
$<HTMLInputElement>('#settings-gestures').onchange = (e) => send({ type: 'settings:gestures', on: (e.target as HTMLInputElement).checked });
$('#gesture-list').replaceChildren(...GESTURES.map((g) => {
  const tr = el('tr');
  tr.append(el('td', { className: 'g', textContent: [...g.strokes].map((c) => STROKE_ARROWS[c as Stroke]).join(' ') }), el('td', { textContent: g.label }));
  return tr;
}));
$<HTMLInputElement>('#settings-reading-offline').onchange = (e) => send({ type: 'settings:reading-offline', on: (e.target as HTMLInputElement).checked });
$('#settings-reading-offline-delete').onclick = () => send({ type: 'reading:delete-offline' });
const sendSpeechSettings = () => send({ type: 'settings:speech', voice: $<HTMLSelectElement>('#speech-voice').value,
  rate: Number($<HTMLSelectElement>('#speech-default-rate').value) });
$('#speech-voice').onchange = sendSpeechSettings;
$('#speech-default-rate').onchange = sendSpeechSettings;
$('#speech-delete').onclick = () => send({ type: 'speech:delete-voices' });
$<HTMLInputElement>('#settings-bookmark-bar').onchange = (e) => send({ type: 'settings:bookmark-bar', show: (e.target as HTMLInputElement).checked });
$('#about-check').onclick = () => send({ type: 'update:check' });
$('#default-set').onclick = () => send({ type: 'default-browser:set' });

// --- sincronização

const SYNC_HELP = {
  google: 'Crie em console.cloud.google.com: um projeto, ative a "Google Drive API", e em Credenciais crie um "ID do cliente OAuth" do tipo "App para computador". Passo a passo em docs/SYNC.md.',
  onedrive: 'Crie em portal.azure.com → Registros de aplicativo: contas pessoais e corporativas, plataforma "Aplicativos móveis e de desktop" com o endereço http://localhost, e a permissão Files.ReadWrite.AppFolder. Passo a passo em docs/SYNC.md.',
};
function renderSync(s: UiState): void {
  const y = s.settings.sync;
  const connected = y.status === 'ok' || y.status === 'syncing' || (y.status === 'error' && y.provider !== null);
  $('#sync-connected').hidden = !connected;
  $('#sync-connecting').hidden = y.status !== 'connecting';
  $('#sync-form').hidden = connected || y.status === 'connecting';
  const name = y.provider === 'google' ? 'Google Drive' : y.provider === 'onedrive' ? 'OneDrive' : '';
  const when = y.lastSync ? `${dayLabel(y.lastSync, Date.now()).toLowerCase()} às ${new Date(y.lastSync).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : 'ainda não';
  const status = $('#sync-status');
  status.className = y.status === 'error' ? 'error' : 'hint';
  status.textContent = y.status === 'syncing' ? `Sincronizando com o ${name}…`
    : y.status === 'connecting' ? 'Esperando o login…'
    : connected ? `${y.error ? `${y.error} ` : ''}Conectado ao ${name}. Última sincronização: ${when}.${y.remembered ? '' : ' Sem chaveiro do sistema: será preciso conectar de novo a cada abertura.'}`
    : y.error ? `Não conectou: ${y.error}` : 'Desligada.';
  $<HTMLButtonElement>('#sync-now').disabled = y.status === 'syncing';
  const provider = $<HTMLSelectElement>('#sync-provider').value as 'google' | 'onedrive';
  $('#sync-secret-row').hidden = provider !== 'google';
  $('#sync-app-help').textContent = SYNC_HELP[provider];
}
$<HTMLSelectElement>('#sync-provider').onchange = () => state && renderSync(state);
$('#sync-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const err = $('#sync-form-error');
  const pass = $<HTMLInputElement>('#sync-pass').value;
  const provider = $<HTMLSelectElement>('#sync-provider').value as 'google' | 'onedrive';
  const secret = $<HTMLInputElement>('#sync-client-secret').value.trim();
  const problem = pass.length < 8 ? 'A senha precisa de pelo menos 8 caracteres.'
    : pass !== $<HTMLInputElement>('#sync-pass2').value ? 'As senhas não conferem.'
    : provider === 'google' && !secret ? 'O Google pede também a chave do aplicativo (Client secret).' : '';
  err.hidden = !problem;
  err.textContent = problem;
  if (problem) return;
  send({ type: 'sync:connect', provider, clientId: $<HTMLInputElement>('#sync-client-id').value.trim(),
    clientSecret: provider === 'google' ? secret : null, passphrase: pass });
  $<HTMLInputElement>('#sync-pass').value = '';
  $<HTMLInputElement>('#sync-pass2').value = '';
});
$('#sync-now').onclick = () => send({ type: 'sync:now' });
$('#sync-cancel').onclick = () => send({ type: 'sync:cancel' });
$('#sync-disconnect').onclick = () => send({ type: 'sync:disconnect' });
$<HTMLSelectElement>('#vault-match').onchange = (e) => send({ type: 'settings:vault-match', match: (e.target as HTMLSelectElement).value === '0' ? 0 : 1 });
$<HTMLInputElement>('#google-compat').onchange = (e) => send({ type: 'settings:google-compat', on: (e.target as HTMLInputElement).checked });
$<HTMLInputElement>('#pip-on-top').onchange = (e) => send({ type: 'settings:pip-on-top', on: (e.target as HTMLInputElement).checked });
$<HTMLInputElement>('#auto-pip').onchange = (e) => send({ type: 'settings:auto-pip', on: (e.target as HTMLInputElement).checked });

function renderSettings(s: UiState): void {
  if (!settingsOpen()) return;
  if (s.activeTabId !== settingsTabId) { closeSettings(); return; } // foi para outra aba
  $<HTMLInputElement>('#settings-bookmark-bar').checked = s.settings.bookmarkBar;
  $<HTMLInputElement>('#settings-reading-offline').checked = s.settings.readingOffline.on;
  $<HTMLInputElement>('#settings-gestures').checked = s.settings.gestures;
  fillFocusForm(s);
  $('#focus-sites-note').textContent = `${s.settings.focus.sites.length} site(s) na lista. Pode colar endereços inteiros: fica só o domínio.`;
  $('#gesture-list').classList.toggle('off', !s.settings.gestures);
  const offMb = s.settings.readingOffline.mb;
  $('#reading-offline-size').textContent = offMb > 0 ? `Em uso: ${offMb.toLocaleString('pt-BR')} MB.` : '';
  $<HTMLButtonElement>('#settings-reading-offline-delete').disabled = offMb === 0;
  $<HTMLInputElement>('#auto-pip').checked = s.settings.autoPip;
  $<HTMLInputElement>('#pip-on-top').checked = s.settings.pipOnTop;
  $<HTMLInputElement>('#google-compat').checked = s.settings.googleCompat;
  $<HTMLSelectElement>('#vault-match').value = s.settings.vaultMatch === 'domain' ? '0' : '1';
  renderSync(s);
  renderAiSettings(s);
  $('#settings-vault-status').textContent = s.vault.status === 'unlocked' ? 'Cofre conectado e desbloqueado.'
    : s.vault.status === 'locked' ? 'Cofre conectado e bloqueado.' : 'Nenhum cofre conectado. Funciona com o Bitwarden oficial ou um servidor próprio (Vaultwarden).';
  renderPasswordHealth(s);
  renderWebApps(s);
  const a = s.updateAbout;
  $('#about-version').textContent = `Apollo ${a.version}`;
  $('#about-status').textContent = !a.enabled ? 'Verificação de versões desligada nesta cópia (desenvolvimento).'
    : a.checking ? 'Verificando…'
    : a.failed ? 'Não foi possível verificar agora (sem conexão?).'
    : a.latest && compareVersions(a.latest, a.version) > 0 ? `Versão ${a.latest} disponível.`
    : a.checked ? `Você está na versão mais recente (verificado às ${new Date(a.checked).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}).`
    : 'Verificação automática a cada 6 horas.';
  $<HTMLButtonElement>('#about-check').disabled = !a.enabled || a.checking;
  const d = s.settings.defaultBrowser;
  $('#default-status').textContent = d === true ? 'O Apollo é o seu navegador padrão: links de outros programas abrem aqui.'
    : d === false ? 'Outro navegador é o padrão hoje.' : 'Links de outros programas abrem no navegador escolhido pelo sistema.';
  $('#default-set').hidden = d === true;
  $<HTMLInputElement>('#download-ask').checked = s.settings.downloadAsk;
  const dd = $<HTMLSelectElement>('#download-days');
  if (document.activeElement !== dd) dd.value = String(s.settings.downloadKeepDays);
  $<HTMLInputElement>('#history-on').checked = s.settings.historyOn;
  $<HTMLInputElement>('#search-suggest-on').checked = s.settings.searchSuggest;
  const tt = $<HTMLSelectElement>('#translate-to');
  if (tt.options.length !== s.settings.translateLanguages.length) {
    tt.replaceChildren(...s.settings.translateLanguages.map((l) => el('option', { value: l.code, textContent: l.name })));
  }
  if (document.activeElement !== tt) tt.value = s.settings.translateTo;
  const sv = $<HTMLSelectElement>('#speech-voice');
  if (sv.options.length !== s.settings.speech.voices.length + 1) {
    sv.replaceChildren(el('option', { value: 'auto', textContent: 'Automática (pelo idioma da página)' }),
      ...s.settings.speech.voices.map((v) => el('option', { value: v.id, textContent: `${v.name} — ${v.license}` })));
  }
  if (document.activeElement !== sv) sv.value = s.settings.speech.voice;
  const sr = $<HTMLSelectElement>('#speech-default-rate');
  if (document.activeElement !== sr) sr.value = String(s.settings.speech.rate);
  const got = s.settings.speech.voices.filter((v) => v.downloaded).map((v) => v.name);
  $('#speech-voices').textContent = s.settings.speech.mb ? `Baixado: ${s.settings.speech.mb} MB${got.length ? ` (${got.join(', ')})` : ''}` : 'Nenhuma voz baixada.';
  $<HTMLButtonElement>('#speech-delete').disabled = !s.settings.speech.mb;
  $('#translate-models').textContent = s.settings.translateModelsMb ? `Modelos baixados: ${s.settings.translateModelsMb} MB` : 'Nenhum modelo baixado.';
  $<HTMLButtonElement>('#translate-delete').disabled = !s.settings.translateModelsMb;
  const sc = $<HTMLSelectElement>('#spellcheck');
  if (document.activeElement !== sc) sc.value = s.settings.spellcheck;
  const t = s.settings.dnsTest;
  const status = $('#dns-status');
  status.className = t.status === 'ok' ? 'ok' : t.status === 'fail' ? 'fail' : '';
  status.textContent = t.status === 'testing' ? 'Testando…'
    : t.status === 'ok' ? `Funcionando (${t.ms} ms) — ${s.settings.dns.provider ?? ''}`
    : t.status === 'fail' ? `Falhou: ${t.error}` : `Em uso: ${s.settings.dns.mode === 'off' ? 'DNS do sistema' : s.settings.dns.provider ?? ''}`;

  $('#global-privacy').replaceChildren(...(Object.keys(PRIVACY_LABELS) as PrivacyFeature[]).map((feature) => {
    const value = s.settings.privacy[feature];
    const input = el('input', { type: 'checkbox', checked: value ?? feature !== 'clearOnClose' });
    input.dataset.feature = feature;
    input.setAttribute('role', 'switch');
    input.onchange = () => send({ type: 'privacy:set', scope: 'global', feature, enabled: input.checked });
    return settingRow(PRIVACY_LABELS[feature], PRIVACY_DESCRIPTIONS[feature], input);
  }));
}

$('#settings-btn').onclick = () => (settingsOpen() ? closeSettings() : openSettings());

const PRIVACY_DESCRIPTIONS: Record<PrivacyFeature, string> = {
  ads: 'Listas de bloqueio atualizadas sozinhas, com filtros que escondem os espaços vazios.',
  trackers: 'Scripts e pixels que seguem você de site em site.',
  thirdPartyCookies: 'Sites da mesma empresa contam como um só.',
  urlCleaning: 'Tira parâmetros como utm_ e fbclid dos links.',
  httpsOnly: 'Endereços http:// abrem pela versão segura; sem ela, aparece um aviso.',
  fingerprinting: 'Esconde detalhes do computador que identificam você sem cookies.',
  clearOnClose: 'Cookies e cache dos sites somem quando a última aba deles fecha.',
};

/** Linha das configurações no visual novo: nome e descrição à esquerda, interruptor à direita. */
function settingRow(name: string | Node[], desc: string | Node[] | null, input: HTMLInputElement): HTMLLabelElement {
  const row = el('label', { className: 'set-row' });
  const txt = el('span', { className: 'txt' });
  const n = el('span', { className: 'name' });
  if (typeof name === 'string') n.textContent = name; else n.append(...name);
  txt.append(n);
  if (desc && desc.length) {
    const d = el('span', { className: 'desc' });
    if (typeof desc === 'string') d.textContent = desc; else d.append(...desc);
    txt.append(d);
  }
  input.classList.add('switch');
  row.append(txt, input);
  return row;
}

/**
 * As opções de liga/desliga das seções (escritas no HTML como caixa + texto + dica) viram linhas com
 * interruptor, agrupadas em cartões; os ids continuam nos mesmos elementos.
 */
function buildSettingRows(): void {
  for (const label of document.querySelectorAll<HTMLLabelElement>('.settings-section > label.remember')) {
    const input = label.querySelector<HTMLInputElement>('input[type=checkbox]');
    if (!input) continue;
    const name = [...label.childNodes].filter((x) => x !== input);
    const first = name[0];
    if (first?.nodeType === Node.TEXT_NODE) first.textContent = (first.textContent ?? '').trimStart();
    let desc: Node[] | null = null;
    const next = label.nextElementSibling;
    if (next instanceof HTMLParagraphElement && next.classList.contains('hint') && !next.id) {
      desc = [...next.childNodes];
      next.remove();
    }
    input.setAttribute('role', 'switch');
    label.replaceWith(settingRow(name, desc, input));
  }
  for (const section of document.querySelectorAll('.settings-section')) {
    let card: HTMLElement | null = null;
    for (const child of [...section.children]) {
      if (child.classList.contains('set-row')) {
        if (!card) { card = el('div', { className: 'set-card' }); child.before(card); }
        card.append(child);
      } else card = null;
    }
  }
}
buildSettingRows();

// Busca nas configurações: mostra só as seções que têm o texto.
$<HTMLInputElement>('#settings-search').addEventListener('input', (e) => {
  const q = (e.target as HTMLInputElement).value.trim().toLocaleLowerCase('pt-BR');
  for (const b of document.querySelectorAll<HTMLElement>('#settings-nav button[data-section]')) {
    const sec = document.querySelector(`.settings-section[data-section="${b.dataset.section}"]`);
    b.hidden = Boolean(q) && !((sec?.textContent ?? '') + b.textContent).toLocaleLowerCase('pt-BR').includes(q);
  }
});
$<HTMLInputElement>('#history-on').onchange = (e) => send({ type: 'settings:history', on: (e.target as HTMLInputElement).checked });
$<HTMLInputElement>('#search-suggest-on').onchange = (e) => send({ type: 'settings:search-suggest', on: (e.target as HTMLInputElement).checked });
$('#history-clear').onclick = () => {
  send({ type: 'history:clear' });
  $('#history-clear').textContent = 'Histórico apagado';
  setTimeout(() => { $('#history-clear').textContent = 'Apagar todo o histórico'; }, 2500);
};
$<HTMLSelectElement>('#download-days').onchange = (e) => send({ type: 'settings:download-days', days: Number((e.target as HTMLSelectElement).value) });
$<HTMLInputElement>('#download-ask').onchange = (e) => send({ type: 'settings:download-ask', ask: (e.target as HTMLInputElement).checked });
$<HTMLSelectElement>('#spellcheck').onchange = (e) =>
  send({ type: 'settings:spellcheck', mode: (e.target as HTMLSelectElement).value as SpellcheckMode });
$('#dns-save').onclick = () => {
  const url = $<HTMLInputElement>('#dns-url').value.trim();
  if (url && !/^https:\/\/[^\s]+$/.test(url)) {
    $('#dns-status').className = 'fail';
    $('#dns-status').textContent = 'O endereço precisa começar com https://';
    return;
  }
  send({ type: 'settings:dns', mode: $<HTMLSelectElement>('#dns-mode').value as DnsMode, dohUrl: url || null });
};
$('#dns-test').onclick = () => send({ type: 'settings:test-dns' });

// ------------------------------------------------------------ cofre (Bitwarden)

const vaultDialog = $<HTMLDialogElement>('#vault-dialog');
const LOCK_LABELS: [number, string][] = [[1, '1 minuto'], [5, '5 minutos'], [15, '15 minutos'], [30, '30 minutos'], [60, '1 hora'], [240, '4 horas']];
$('#vault-lock-after').replaceChildren(...LOCK_LABELS.map(([m, t]) => el('option', { value: String(m), textContent: t })));

/** Senhas e segredos saem dos campos assim que enviados. */
const takeSecret = (sel: string) => { const i = $<HTMLInputElement>(sel); const v = i.value; i.value = ''; return v; };

function renderVault(s: UiState): void {
  const v = s.vault;
  $('#vault-btn').classList.toggle('unlocked', v.status === 'unlocked');
  $('#vault-btn').title = v.status === 'unlocked' ? `Bitwarden: desbloqueado (${v.count} logins)`
    : v.status === 'locked' ? 'Bitwarden: bloqueado' : 'Bitwarden: conectar';
  if (!vaultDialog.open) return;

  $('#vault-connect').hidden = v.status !== 'disconnected';
  $('#vault-locked').hidden = v.status !== 'locked';
  $('#vault-unlocked').hidden = v.status !== 'unlocked';
  $('#vault-no-keyring').hidden = v.canRemember;
  $('#vault-account').textContent = `${v.email} — ${v.server}`;
  const sync = v.lastSync ? new Date(v.lastSync).toLocaleString('pt-BR') : 'nunca';
  $('#vault-summary').textContent = `${v.count} logins no cofre (${v.server}). Última sincronização: ${sync}.`;
  const lock = $<HTMLSelectElement>('#vault-lock-after');
  if (document.activeElement !== lock) lock.value = String(v.lockAfterMin);
  $<HTMLSelectElement>('#gen-length').value = String(s.generator.length);
  $<HTMLInputElement>('#gen-symbols').checked = s.generator.symbols;

  const err = $('#vault-error');
  err.hidden = !v.error;
  err.textContent = v.error ?? '';
  $('#vault-disconnect').hidden = v.status === 'disconnected';
  const primary = $<HTMLButtonElement>('#vault-primary');
  const secondary = $<HTMLButtonElement>('#vault-secondary');
  primary.disabled = v.busy;
  secondary.disabled = v.busy;
  primary.textContent = v.busy ? 'Aguarde…' : v.status === 'disconnected' ? 'Conectar' : v.status === 'locked' ? 'Desbloquear' : 'Bloquear';
  secondary.hidden = v.status !== 'unlocked';
  secondary.textContent = 'Sincronizar';
  // Cabeçalho e rodapé do visual: conta e estado; última sincronização e bloqueio automático.
  $('#vault-sub').textContent = v.status === 'disconnected' ? 'Não conectado'
    : `${v.email ?? ''} · ${v.status === 'unlocked' ? 'desbloqueado' : 'bloqueado'}`;
  $('#vault-lock').hidden = v.status !== 'unlocked';
  primary.hidden = v.status === 'unlocked';
  $('#vault-foot').hidden = v.status !== 'unlocked';
  $('#vault-synced').textContent = v.lastSync
    ? `Sincronizado ${dayLabel(v.lastSync, Date.now()) === 'Hoje' ? 'às' : 'em'} ${dayLabel(v.lastSync, Date.now()) === 'Hoje'
      ? new Date(v.lastSync).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : new Date(v.lastSync).toLocaleDateString('pt-BR')}`
    : 'Ainda não sincronizado';
  $('#vault-locks').textContent = v.lockAfterMin > 0 ? `Bloqueia após ${hibernateLabel(v.lockAfterMin)}` : '';
}

function openVault(): void {
  if (!state) return;
  if (!vaultDialog.open) vaultDialog.showModal();
  renderVault(state);
  const focus = state.vault.status === 'locked' ? '#vault-password' : state.vault.status === 'disconnected' ? '#vault-client-id' : null;
  if (!focus) return;
  $(focus).focus();
  // Vindo da chave (ou da página), o teclado chega à interface um instante depois, e o navegador
  // devolve o cursor para onde ele estava antes: põe de novo no campo.
  if (!document.hasFocus()) {
    window.addEventListener('focus', () => {
      if (vaultDialog.open && (document.activeElement === document.body || document.activeElement === null)) $(focus).focus();
    }, { once: true });
  }
}

$('#vault-btn').onclick = openVault;
$('#vault-lock').onclick = () => send({ type: 'vault:lock' });
$('#gen-length').replaceChildren(...GENERATOR_LENGTHS.map((n) => el('option', { value: String(n), textContent: `${n} caracteres` })));
const sendGenerator = () => send({ type: 'vault:generator', length: Number($<HTMLSelectElement>('#gen-length').value),
  symbols: $<HTMLInputElement>('#gen-symbols').checked });
$<HTMLSelectElement>('#gen-length').onchange = sendGenerator;
$<HTMLInputElement>('#gen-symbols').onchange = sendGenerator;
const answerSave = (action: 'save' | 'dismiss' | 'never') => {
  const promptId = $('#save-bar').dataset.promptId;
  if (promptId) send({ type: 'vault:save-answer', promptId, action });
};
$('#save-yes').onclick = () => {
  if (state?.savePrompt?.mode === 'locked') openVault(); // depois de desbloquear, a barra vira "Salvar"
  else answerSave('save');
};
$('#save-no').onclick = () => answerSave('dismiss');
$('#save-never').onclick = () => answerSave('never');
vaultDialog.addEventListener('close', () => {
  for (const sel of ['#vault-client-secret', '#vault-connect-password', '#vault-password']) $<HTMLInputElement>(sel).value = '';
});
$('#vault-close').onclick = () => vaultDialog.close();
$<HTMLSelectElement>('#vault-server').onchange = (e) => {
  $('#vault-custom-row').hidden = (e.target as HTMLSelectElement).value !== 'custom';
};
$<HTMLSelectElement>('#vault-lock-after').onchange = (e) =>
  send({ type: 'vault:lock-after', minutes: Number((e.target as HTMLSelectElement).value) });
$('#vault-secondary').onclick = () => send({ type: 'vault:sync' });
$('#vault-disconnect').onclick = () => {
  const btn = $<HTMLButtonElement>('#vault-disconnect');
  if (btn.dataset.armed !== '1') {
    btn.dataset.armed = '1';
    btn.textContent = 'Clique de novo: esquece a conta neste computador';
    setTimeout(() => { btn.dataset.armed = ''; btn.textContent = 'Desconectar'; }, 4000);
    return;
  }
  btn.dataset.armed = '';
  btn.textContent = 'Desconectar';
  send({ type: 'vault:disconnect' });
};
$('#vault-form').addEventListener('submit', (e) => {
  e.preventDefault(); // o diálogo continua aberto: o resultado chega pelo estado
  const v = state?.vault;
  if (!v || v.busy) return;
  if (v.status === 'disconnected') {
    const choice = $<HTMLSelectElement>('#vault-server').value;
    const server = choice === 'custom' ? $<HTMLInputElement>('#vault-custom').value.trim() : choice;
    send({ type: 'vault:connect', server, clientId: $<HTMLInputElement>('#vault-client-id').value.trim(),
      clientSecret: takeSecret('#vault-client-secret'), password: takeSecret('#vault-connect-password') });
  } else if (v.status === 'locked') {
    send({ type: 'vault:unlock', password: takeSecret('#vault-password') });
  } else {
    send({ type: 'vault:lock' });
  }
});

// ------------------------------------------------------------ painéis laterais

const panelEls = new Map<string, HTMLElement>();
const panelArea = $('#panel-area');

function renderPanels(s: UiState): void {
  const wsColor = new Map(s.workspaces.map((w) => [w.id, w.color]));
  const wsName = new Map(s.workspaces.map((w) => [w.id, w.name]));
  reconcile($('#panel-list'), panelEls, s.panels, (p) => p.id, (p) => {
    const b = el('button', { className: 'rail-btn' });
    b.dataset.panelId = p.id;
    b.onclick = () => send({ type: 'panel:toggle', panelId: p.id });
    b.oncontextmenu = (e) => { e.preventDefault(); send({ type: 'panel:menu', panelId: p.id, x: e.clientX, y: e.clientY }); };
    return b;
  }, (b, p) => {
    b.classList.toggle('active', p.id === s.activePanelId);
    b.classList.toggle('sleeping', !p.loaded);
    b.title = `${p.title || p.url}\nLogins do workspace ${wsName.get(p.workspaceId) ?? ''}\nBotão direito: opções`;
    const letter = (p.title || new URL(p.url).hostname.replace(/^www\./, '')).charAt(0).toUpperCase();
    const img = b.querySelector('img');
    if (p.favicon) {
      if (!img || img.getAttribute('src') !== p.favicon) {
        const i = el('img', { src: p.favicon, alt: '' });
        i.onerror = () => { i.remove(); b.prepend(letter); };
        b.replaceChildren(i);
      }
    } else if (img || !b.firstChild || b.firstChild.nodeType !== Node.TEXT_NODE) {
      b.replaceChildren(letter);
    }
    let dot = b.querySelector<HTMLElement>('.ws-dot');
    if (!dot) { dot = el('span', { className: 'ws-dot' }); b.appendChild(dot); }
    dot.style.background = wsColor.get(p.workspaceId) ?? 'transparent';
  });
  const active = s.panels.find((p) => p.id === s.activePanelId);
  const open = Boolean(active) || s.ai.open || s.notes.open;
  panelArea.hidden = !open;
  $('#panel-resizer').hidden = !open;
  const width = s.ai.open ? s.ai.width : s.notes.open ? s.notes.width : active?.width;
  renderNotes(s);
  renderAiBar(s);
  if (width && !resizing) panelArea.style.width = `${width}px`;
  $('#ai-btn').classList.toggle('active', s.ai.open);
}
$('#ai-btn').onclick = () => send({ type: 'ai:toggle' });

// Barra do painel de IA: troca de assistente (site oficial com a assinatura, ou chave de API) e
// ações que põem a página, o trecho ou a captura no campo de mensagem do site.
const aiTabEls = new Map<string, HTMLElement>();
function renderAiBar(s: UiState): void {
  const a = s.ai;
  const bar = $('#ai-bar');
  bar.hidden = !a.open;
  if (!a.open) return;
  bar.classList.toggle('api', a.assistant === 'api');
  bar.classList.toggle('loading', a.loading);
  reconcile($('#ai-tabs'), aiTabEls, a.assistants, (x) => x.id, (x) => {
    const b = el('button', { type: 'button', textContent: x.name });
    b.setAttribute('role', 'tab');
    b.dataset.assistant = x.id;
    b.onclick = () => send({ type: 'ai:assistant', assistant: x.id });
    return b;
  }, (b, x) => {
    b.setAttribute('aria-selected', String(x.id === a.assistant));
    b.classList.toggle('loaded', x.loaded && x.id !== 'api');
    b.title = x.id === 'api' ? 'Conversa no Apollo com a sua chave de API' : `${x.name} com a sua conta (site oficial)${x.loaded ? ' — aberto' : ''}`;
  });
  const others = a.assistants.filter((x) => x.id !== 'api' && x.id !== a.assistant).length;
  ($('#ai-send-to') as HTMLButtonElement).disabled = others === 0;
  $('#ai-notice').hidden = !a.notice;
  $('#ai-actions').hidden = Boolean(a.notice);
  $('#ai-notice-text').textContent = a.notice ?? '';
  $('#ai-notice-text').title = a.notice ?? '';
}
$('#ai-page').onclick = () => send({ type: 'ai:attach-page' });
$('#ai-selection').onclick = () => send({ type: 'ai:attach-selection' });
$('#ai-capture').onclick = () => send({ type: 'capture:start', forAi: true });
$('#ai-new').onclick = () => send({ type: 'ai:new-chat' });
$('#ai-reload').onclick = () => send({ type: 'ai:reload' });
$('#ai-notice-close').onclick = () => send({ type: 'ai:dismiss' });
$('#ai-send-to').onclick = (e) => {
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
  send({ type: 'ai:send-to-menu', x: Math.round(r.left), y: Math.round(r.bottom) });
};

// ------------------------------------------------------------ notas por site

const notesText = $<HTMLTextAreaElement>('#notes-text');
/** Nota sendo editada: site, e texto ainda não enviado (salva 400 ms depois de parar de digitar). */
let notesSite: string | null = null;
let notesTimer: ReturnType<typeof setTimeout> | null = null;
let notesDirty = false;
let notesOthersKey = '';
function flushNote(): void {
  if (notesTimer) { clearTimeout(notesTimer); notesTimer = null; }
  if (!notesDirty || !notesSite) return;
  notesDirty = false;
  send({ type: 'notes:save', site: notesSite, text: notesText.value });
}
notesText.addEventListener('input', () => {
  notesDirty = true;
  $('#notes-status').textContent = 'Salvando…';
  if (notesTimer) clearTimeout(notesTimer);
  notesTimer = setTimeout(flushNote, 400);
});
notesText.addEventListener('blur', flushNote);
$('#notes-btn').onclick = () => { flushNote(); send({ type: 'notes:toggle' }); };
$('#notes-close').onclick = () => { flushNote(); send({ type: 'notes:toggle' }); };

function renderNotes(s: UiState): void {
  const n = s.notes;
  const btn = $('#notes-btn');
  btn.classList.toggle('active', n.open);
  btn.querySelector<HTMLElement>('.dot')!.hidden = !n.hasNote;
  btn.title = n.hasNote ? `Notas: ${n.site} tem uma nota` : 'Notas deste site';
  $('#notes-pane').hidden = !n.open;
  if (!n.open) { flushNote(); notesSite = null; return; }
  if (n.site !== notesSite) {
    flushNote(); // trocou de site com texto ainda não salvo: vai para o site anterior
    notesSite = n.site;
    notesText.value = n.note?.text ?? '';
  } else if (!notesDirty && document.activeElement !== notesText) {
    notesText.value = n.note?.text ?? '';
  }
  $('#notes-site').textContent = n.site ?? '';
  $('#notes-nosite').hidden = n.site !== null;
  notesText.disabled = n.site === null;
  if (!notesDirty) $('#notes-status').textContent = n.note ? `Salva automaticamente ${ago(n.note.updatedAt)} · vale para todo o site` : 'Salva automaticamente · vale para todo o site';
  const key = JSON.stringify(n.others.map((o) => [o.site, o.updatedAt]));
  if (key !== notesOthersKey) {
    notesOthersKey = key;
    $('#notes-others-box').hidden = !n.others.length;
    $('#notes-others-title').textContent = `Outras notas deste workspace (${n.others.length})`;
    $('#notes-others').replaceChildren(...n.others.map((o) => {
      const li = el('li', { title: `Abrir ${o.site}` });
      li.append(el('span', { className: 's', textContent: o.site }), el('span', { className: 'p', textContent: o.text.slice(0, 140) }));
      li.onclick = () => send({ type: 'notes:open-site', site: o.site });
      return li;
    }));
  }
}

// Arrastar a borda: largura ao vivo (o main acompanha pelo ResizeObserver) e salva ao soltar.
/** id null = painel de IA. */
let resizing: { id: string | null; startX: number; startWidth: number } | null = null;
const resizer = $('#panel-resizer');
const clampWidth = (w: number) => Math.round(Math.min(Math.max(w, PANEL_MIN_WIDTH),
  Math.min(PANEL_MAX_WIDTH, window.innerWidth - 300)));
resizer.addEventListener('pointerdown', (e) => {
  if (!state?.activePanelId && !state?.ai.open && !state?.notes.open) return;
  e.preventDefault();
  resizer.setPointerCapture(e.pointerId); // continua recebendo o mouse mesmo sobre a página
  resizer.classList.add('dragging');
  resizing = { id: state.ai.open ? null : state.notes.open ? 'notes' : state.activePanelId, startX: e.clientX, startWidth: panelArea.getBoundingClientRect().width };
});
resizer.addEventListener('pointermove', (e) => {
  if (!resizing) return;
  panelArea.style.width = `${clampWidth(resizing.startWidth + (resizing.startX - e.clientX))}px`;
});
const endResize = (e: PointerEvent) => {
  if (!resizing) return;
  const { id } = resizing;
  resizing = null;
  resizer.classList.remove('dragging');
  if (resizer.hasPointerCapture(e.pointerId)) resizer.releasePointerCapture(e.pointerId);
  const width = clampWidth(panelArea.getBoundingClientRect().width);
  send(id === 'notes' ? { type: 'notes:width', width } : id ? { type: 'panel:set', panelId: id, width } : { type: 'ai:width', width });
};
resizer.addEventListener('pointerup', endResize);
resizer.addEventListener('pointercancel', endResize);
resizer.addEventListener('dblclick', () => {
  if (state?.ai.open) send({ type: 'ai:width', width: PANEL_DEFAULT_WIDTH });
  else if (state?.notes.open) send({ type: 'notes:width', width: PANEL_DEFAULT_WIDTH });
  else if (state?.activePanelId) send({ type: 'panel:set', panelId: state.activePanelId, width: PANEL_DEFAULT_WIDTH });
});

const sendPanelBounds = () => {
  const r = panelArea.getBoundingClientRect();
  send({ type: 'panel:bounds', x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) });
};
new ResizeObserver(sendPanelBounds).observe(panelArea);

const panelDialog = $<HTMLDialogElement>('#panel-dialog');
$('#panel-suggestions').replaceChildren(...PANEL_SUGGESTIONS.map((sug) => {
  const b = el('button', { type: 'button', textContent: sug.name });
  b.onclick = () => {
    $<HTMLInputElement>('#panel-url').value = sug.url;
    $<HTMLInputElement>('#panel-mobile').checked = Boolean(sug.mobile);
  };
  return b;
}));
$('#panel-add').onclick = () => {
  if (!state) return;
  $('#panel-ws').replaceChildren(...state.workspaces.map((w) => el('option', { value: w.id, textContent: w.name, selected: w.id === state!.activeWorkspaceId })));
  $<HTMLInputElement>('#panel-url').value = '';
  $<HTMLInputElement>('#panel-mobile').checked = false;
  panelDialog.showModal();
  $('#panel-url').focus();
};
$('#panel-cancel').onclick = () => panelDialog.close();
$('#panel-form').addEventListener('submit', (e) => {
  const raw = $<HTMLInputElement>('#panel-url').value.trim();
  const url = normalizeUrl(raw);
  if (!url || !/^https?:\/\//.test(url) || url.startsWith(SEARCH_URL)) {
    e.preventDefault(); // continua aberto: precisa de um endereço
    $('#panel-url').focus();
    return;
  }
  send({ type: 'panel:add', url, workspaceId: $<HTMLSelectElement>('#panel-ws').value, mobile: $<HTMLInputElement>('#panel-mobile').checked });
});

// ------------------------------------------------------------ módulos e personalizações

let editingCustom: string | null = null; // id em edição (null = nova)

function renderModules(s: UiState): void {
  if (!settingsOpen() || settingsSection !== 'modules') return;
  $('#modules-list').replaceChildren(...s.modules.map((m) => {
    const label = el('label', { className: 'module-row' });
    const cb = el('input', { type: 'checkbox', checked: m.enabled });
    cb.dataset.moduleId = m.id;
    cb.onchange = () => send({ type: 'module:set', moduleId: m.id, enabled: cb.checked });
    const text = el('span');
    text.append(el('b', { textContent: m.name }), el('small', { textContent: m.description }));
    label.append(cb, text);
    return label;
  }));
  $('#custom-list').replaceChildren(...(s.customizations.length ? s.customizations.map((c) => {
    const li = el('li', { className: c.enabled ? '' : 'off' });
    li.dataset.customId = c.id;
    li.append(el('b', { textContent: c.name }), el('span', { className: 'sites', textContent: c.sites }),
      el('small', { textContent: [c.css.trim() && 'CSS', c.js.trim() && 'JS'].filter(Boolean).join(' + ') || 'vazia' }));
    li.onclick = () => openCustomEditor(c.id);
    return li;
  }) : [el('li', { className: 'off', textContent: 'Nenhuma personalização ainda.' })]));
}

function showModulesView(editor: boolean): void {
  $('#modules-main').hidden = editor;
  $('#custom-editor').hidden = !editor;
}

function openModules(): void {
  openSettings('modules');
}

function openCustomEditor(id: string | null): void {
  const c = id ? state?.customizations.find((x) => x.id === id) : null;
  editingCustom = c?.id ?? null;
  $('#custom-title').textContent = c ? 'Editar personalização' : 'Nova personalização';
  $<HTMLInputElement>('#custom-name').value = c?.name ?? '';
  $<HTMLInputElement>('#custom-sites').value = c?.sites ?? (state?.sitePrivacy?.site ?? '');
  $<HTMLTextAreaElement>('#custom-css').value = c?.css ?? '';
  $<HTMLTextAreaElement>('#custom-js').value = c?.js ?? '';
  $<HTMLInputElement>('#custom-enabled').checked = c?.enabled ?? true;
  $('#custom-delete').hidden = !c;
  showModulesView(true);
  $('#custom-name').focus();
}

$('#custom-new').onclick = () => openCustomEditor(null);
$('#custom-cancel').onclick = () => showModulesView(false);
$('#custom-save').onclick = () => {
  const name = $<HTMLInputElement>('#custom-name').value.trim();
  const sites = $<HTMLInputElement>('#custom-sites').value.trim();
  if (!name || !sites) { $(name ? '#custom-sites' : '#custom-name').focus(); return; }
  send({ type: 'custom:save', ...(editingCustom ? { id: editingCustom } : {}), name, sites,
    css: $<HTMLTextAreaElement>('#custom-css').value, js: $<HTMLTextAreaElement>('#custom-js').value,
    enabled: $<HTMLInputElement>('#custom-enabled').checked });
  showModulesView(false);
};
$('#custom-delete').onclick = () => {
  if (editingCustom) send({ type: 'custom:delete', id: editingCustom });
  showModulesView(false);
};

// ------------------------------------------------------------ compartilhar tela

const screenDialog = $<HTMLDialogElement>('#screen-dialog');
let screenRequestId: string | null = null;
let screenSelected: string | null = null;

const SCREEN_GROUPS: [ScreenSource['kind'], string][] = [
  ['system', 'Tela ou janela'], ['screen', 'Tela inteira'], ['window', 'Janela'], ['tab', 'Aba do Apollo'],
];

function renderScreenPicker(s: UiState): void {
  const p = s.screenPicker;
  if (!p) {
    if (screenDialog.open) { screenRequestId = null; screenDialog.close(); }
    return;
  }
  if (screenRequestId === p.id) return; // já desenhado
  screenRequestId = p.id;
  screenSelected = null;
  for (const d of document.querySelectorAll<HTMLDialogElement>('dialog[open]')) if (d !== screenDialog) d.close();
  $('#screen-origin').textContent = `${new URL(p.origin).host} quer ver o que você escolher.`;
  const select = (id: string, btn: HTMLElement) => {
    screenSelected = id;
    for (const b of document.querySelectorAll('.screen-src.selected')) b.classList.remove('selected');
    btn.classList.add('selected');
    $<HTMLButtonElement>('#screen-share').disabled = false;
    // Áudio: da aba (qualquer sistema) ou do computador (só Windows).
    const kind = p.sources.find((x) => x.id === id)!.kind;
    const audioOk = p.audioRequested && (kind === 'tab' || (p.systemAudio && kind !== 'system'));
    $('#screen-audio-row').hidden = !audioOk;
    $('#screen-audio-label').textContent = kind === 'tab' ? 'Compartilhar o áudio da aba' : 'Compartilhar o som do computador';
  };
  $('#screen-sources').replaceChildren(...SCREEN_GROUPS.flatMap(([kind, title]) => {
    const items = p.sources.filter((x) => x.kind === kind);
    if (!items.length) return [];
    const grid = el('div', { className: 'grid' });
    grid.append(...items.map((src) => {
      const b = el('button', { type: 'button', className: 'screen-src' });
      b.dataset.sourceId = src.id;
      b.append(src.thumbnail ? el('img', { src: src.thumbnail, alt: '' }) : el('div', { className: 'nothumb', textContent: kind === 'system' ? '🖥' : '▢' }),
        el('span', { textContent: src.name, title: src.name }));
      b.onclick = () => select(src.id, b);
      b.ondblclick = () => { select(src.id, b); $<HTMLFormElement>('#screen-form').requestSubmit(); };
      return b;
    }));
    const section = el('section');
    section.append(el('h3', { textContent: title }), grid);
    return [section];
  }));
  $('#screen-audio-row').hidden = true;
  $<HTMLInputElement>('#screen-audio').checked = false;
  $<HTMLButtonElement>('#screen-share').disabled = true;
  if (!screenDialog.open) screenDialog.showModal();
}

const answerScreen = (sourceId: string | null) => {
  const id = screenRequestId;
  screenRequestId = null;
  if (id) send({ type: 'screen:pick', requestId: id, sourceId, audio: $<HTMLInputElement>('#screen-audio').checked });
};
$('#screen-form').addEventListener('submit', (e) => {
  e.preventDefault();
  if (!screenSelected) return;
  answerScreen(screenSelected);
  screenDialog.close();
});
$('#screen-cancel').onclick = () => screenDialog.close();
// Fechar de qualquer jeito (Esc, Cancelar) sem escolher = negar.
screenDialog.addEventListener('close', () => { if (screenRequestId) answerScreen(null); });

// ------------------------------------------------------------ passkeys (Bitwarden)

const passkeyDialog = $<HTMLDialogElement>('#passkey-dialog');
let passkeyShown: string | null = null;
let passkeyKey = '';
let passkeyChoice: string | null = null;

function renderPasskey(s: UiState): void {
  const p = s.passkeyPrompt;
  if (!p) {
    if (passkeyDialog.open) { passkeyShown = null; passkeyDialog.close(); }
    passkeyShown = null;
    return;
  }
  // Outro diálogo aberto (ex.: desbloqueando o Bitwarden): espera ele fechar.
  const other = [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')].some((d) => d !== passkeyDialog);
  if (other) return;
  if (passkeyShown !== p.id) { passkeyShown = p.id; passkeyChoice = p.selected; passkeyKey = ''; }
  const key = JSON.stringify(p);
  if (key !== passkeyKey) {
    passkeyKey = key;
    const create = p.kind === 'create';
    $('#passkey-title').textContent = create ? 'Salvar passkey no Bitwarden' : 'Entrar com passkey';
    $('#passkey-hint').textContent = create
      ? `${p.site} quer criar uma passkey${p.userName ? ` para ${p.userName}` : ''}. Ela fica guardada no seu Bitwarden.`
      : `${p.site} pede uma passkey. Escolha qual usar (guardadas no seu Bitwarden).`;
    const msg = p.vault === 'disconnected' ? 'Conecte o Bitwarden para usar passkeys no Apollo.'
      : p.vault === 'locked' ? 'Desbloqueie o Bitwarden para continuar.' : p.message;
    $('#passkey-message').hidden = !msg;
    $('#passkey-message').textContent = msg ?? '';
    $('#passkey-error').hidden = !p.error;
    $('#passkey-error').textContent = p.error ?? '';
    // Escolha que sumiu (ou nenhuma ainda, ex.: acabou de desbloquear): volta para a sugerida.
    if (!passkeyChoice || !p.options.some((o) => o.id === passkeyChoice)) passkeyChoice = p.selected;
    $('#passkey-options').replaceChildren(...p.options.map((o) => {
      const b = el('button', { type: 'button', className: `passkey-opt${o.id === passkeyChoice ? ' selected' : ''}${o.replaces ? ' replaces' : ''}` });
      b.dataset.option = o.id;
      b.append(el('span', { className: 't', textContent: o.label }), ...(o.detail ? [el('span', { className: 'd', textContent: o.detail })] : []));
      b.onclick = () => { passkeyChoice = o.id; passkeyKey = ''; renderPasskey(state!); };
      b.ondblclick = () => { passkeyChoice = o.id; answerPasskey(o.id); };
      return b;
    }));
    const needsVault = p.vault !== 'unlocked';
    $('#passkey-unlock').hidden = !needsVault;
    $('#passkey-unlock').textContent = p.vault === 'disconnected' ? 'Conectar o Bitwarden' : 'Desbloquear o Bitwarden';
    const ok = $<HTMLButtonElement>('#passkey-ok');
    ok.hidden = needsVault || !p.options.length;
    ok.disabled = p.busy || !passkeyChoice;
    ok.textContent = p.busy ? 'Salvando…' : create ? 'Salvar passkey' : 'Entrar';
    $('#passkey-fallback').hidden = !p.canFallback;
    $<HTMLButtonElement>('#passkey-cancel').disabled = p.busy;
  }
  if (!passkeyDialog.open) passkeyDialog.showModal();
}

const answerPasskey = (choice: string | null, fallback = false) => {
  const p = state?.passkeyPrompt;
  if (p) send({ type: 'passkey:answer', promptId: p.id, choice, ...(fallback ? { fallback: true } : {}) });
};
$('#passkey-form').addEventListener('submit', (e) => { e.preventDefault(); if (passkeyChoice) answerPasskey(passkeyChoice); });
$('#passkey-cancel').onclick = () => answerPasskey(null);
$('#passkey-fallback').onclick = () => answerPasskey(null, true);
$('#passkey-unlock').onclick = () => { passkeyDialog.close(); openVault(); };
// Esc: cancela (o site recebe "cancelado"), a não ser que a janela tenha sido fechada para desbloquear.
passkeyDialog.addEventListener('cancel', (e) => { e.preventDefault(); if (!state?.passkeyPrompt?.busy) answerPasskey(null); });
// Fechou o desbloqueio: a janela da passkey volta (com as passkeys, se desbloqueou).
vaultDialog.addEventListener('close', () => { passkeyKey = ''; if (state) renderPasskey(state); });

// ------------------------------------------------------------ códigos de verificação (TOTP)

const totpDialog = $<HTMLDialogElement>('#totp-dialog');
let totpItems: TotpCodeInfo[] = [];
let totpTimer: ReturnType<typeof setInterval> | null = null;

const groupCode = (c: string) => (c.length === 6 ? `${c.slice(0, 3)} ${c.slice(3)}` : c);

let totpKey = '';
/** Redesenha só quando a lista muda; a cada segundo troca apenas código e segundos (senão o clique se perde). */
function renderTotpList(): void {
  const q = fold($<HTMLInputElement>('#totp-q').value.trim());
  const items = totpItems.filter((i) => !q || fold(`${i.name} ${i.username ?? ''}`).includes(q));
  $('#totp-empty').hidden = totpItems.length > 0;
  const key = items.map((i) => i.id).join(',');
  const list = $('#totp-list');
  if (key === totpKey) {
    for (const i of items) {
      const b = list.querySelector<HTMLElement>(`.totp-item[data-item-id="${CSS.escape(i.id)}"]`);
      if (!b) continue;
      b.querySelector('.c')!.textContent = groupCode(i.code);
      const sec = b.querySelector('.s')!;
      sec.textContent = `${i.remaining}s`;
      sec.classList.toggle('low', i.remaining <= 5);
    }
    return;
  }
  totpKey = key;
  list.replaceChildren(...items.map((i) => {
    const b = el('button', { type: 'button', className: 'totp-item', title: 'Clique para copiar' });
    b.dataset.itemId = i.id;
    b.append(el('span', { className: 'n', textContent: i.name }), el('span', { className: 'c', textContent: groupCode(i.code) }),
      el('span', { className: `s${i.remaining <= 5 ? ' low' : ''}`, textContent: `${i.remaining}s` }),
      el('span', { className: 'u', textContent: i.username ?? '' }));
    b.onclick = () => {
      send({ type: 'vault:copy', itemId: i.id, what: 'totp' });
      $('#totp-copied').hidden = false;
    };
    const li = el('li');
    li.append(b);
    return li;
  }));
}

function openTotpList(): void {
  if (!totpDialog.open) totpDialog.showModal();
  $<HTMLInputElement>('#totp-q').value = '';
  $('#totp-copied').hidden = true;
  $('#totp-q').focus();
  // Os códigos trocam a cada 30 s: pede de novo a cada segundo enquanto a janela está aberta.
  totpTimer ??= setInterval(() => send({ type: 'vault:totp-codes' }), 1000);
}
totpDialog.addEventListener('close', () => {
  if (totpTimer) clearInterval(totpTimer);
  totpTimer = null;
  totpItems = [];
  totpKey = '';
});
$('#totp-q').addEventListener('input', renderTotpList);

// ------------------------------------------------------------ cadastrar o autenticador do site

const totpSetupDialog = $<HTMLDialogElement>('#totp-setup-dialog');
let totpSetupShown: string | null = null;

function renderTotpSetup(s: UiState): void {
  const t = s.totpSetup;
  if (!t) {
    if (totpSetupDialog.open) { totpSetupShown = null; totpSetupDialog.close(); }
    totpSetupShown = null;
    return;
  }
  if (totpSetupShown !== t.id) {
    totpSetupShown = t.id;
    const f = t.found;
    $('#totp-setup-hint').textContent = f
      ? `Encontrei o QR code do autenticador${f.issuer ? ` de ${f.issuer}` : ''}${f.account ? ` (${f.account})` : ''} nesta página. Escolha em qual login do Bitwarden guardar.`
      : `Não encontrei um QR code de autenticador visível nesta página de ${t.site}. Cole a chave que o site mostra (geralmente em "não consegue ler o código?").`;
    $('#totp-setup-secret-row').hidden = Boolean(f);
    $<HTMLInputElement>('#totp-setup-secret').value = '';
    $('#totp-setup-target').replaceChildren(...t.targets.map((o) => el('option', { value: o.id,
      textContent: o.hasTotp ? `${o.label} (troca o autenticador atual)` : o.label })));
    $<HTMLSelectElement>('#totp-setup-target').value = t.suggested;
  }
  $('#totp-setup-error').hidden = !t.error;
  $('#totp-setup-error').textContent = t.error ?? '';
  const save = $<HTMLButtonElement>('#totp-setup-save');
  save.disabled = t.busy;
  save.textContent = t.busy ? 'Salvando…' : 'Salvar no Bitwarden';
  $<HTMLButtonElement>('#totp-setup-cancel').disabled = t.busy;
  if (!totpSetupDialog.open) {
    totpSetupDialog.showModal();
    if (!t.found) $('#totp-setup-secret').focus();
  }
}

const answerTotpSetup = (target: string | null) => {
  const t = state?.totpSetup;
  if (!t) return;
  const secret = $<HTMLInputElement>('#totp-setup-secret').value.trim();
  send({ type: 'totp:setup-answer', setupId: t.id, target, ...(target && !t.found ? { secret } : {}) });
};
$('#totp-setup-form').addEventListener('submit', (e) => { e.preventDefault(); answerTotpSetup($<HTMLSelectElement>('#totp-setup-target').value); });
$('#totp-setup-cancel').onclick = () => answerTotpSetup(null);
totpSetupDialog.addEventListener('cancel', (e) => { e.preventDefault(); if (!state?.totpSetup?.busy) answerTotpSetup(null); });

// ------------------------------------------------------------ paleta de comandos (Ctrl+K)

const palette = $<HTMLDialogElement>('#palette');
const paletteInput = $<HTMLInputElement>('#palette-input');
let paletteItems: PaletteItem[] = [];
let paletteSel = 0;

/** Ícone de cada grupo da paleta (o quadradinho à esquerda de cada linha, como no visual). */
const PALETTE_ICONS: Record<PaletteItem['group'], string> = {
  Abas: 'M3 6h18v13H3zM3 10h18',
  Favoritos: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z',
  Histórico: 'M12 3a9 9 0 1 0 9 9M12 7v5l3 2M21 3v5h-5',
  Workspaces: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  Painéis: 'M3 5h18v14H3zM15 5v14',
  Ações: 'M13 3 5 14h6l-1 7 8-11h-6z',
  Abrir: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
};

function renderPalette(): void {
  if (!palette.open || !state) return;
  const query = paletteInput.value;
  paletteItems = buildItems({ state, query, openUrl: query.trim() ? normalizeUrl(query) : null });
  paletteSel = Math.min(paletteSel, Math.max(0, paletteItems.length - 1));
  const list = $('#palette-list');
  const nodes: HTMLElement[] = [];
  let group = '';
  paletteItems.forEach((it, i) => {
    if (it.group !== group) { group = it.group; nodes.push(el('li', { className: 'group', textContent: group })); }
    const li = el('li', { className: `item${i === paletteSel ? ' selected' : ''}` });
    li.setAttribute('role', 'option');
    li.dataset.index = String(i);
    const tile = el('span', { className: 'tile' });
    tile.innerHTML = `<svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path d="${PALETTE_ICONS[it.group]}"/></svg>`;
    li.append(tile, el('span', { className: 'title', textContent: it.title }), el('span', { className: 'detail', textContent: it.detail }));
    li.onmousemove = () => { if (paletteSel !== i) { paletteSel = i; renderPalette(); } };
    li.onclick = () => runPalette(i);
    nodes.push(li);
  });
  list.replaceChildren(...nodes);
  list.querySelector('.selected')?.scrollIntoView({ block: 'nearest' });
}

function openPalette(): void {
  if (palette.open) { paletteInput.select(); return; }
  for (const d of document.querySelectorAll<HTMLDialogElement>('dialog[open]')) d.close();
  paletteInput.value = '';
  paletteSel = 0;
  send({ type: 'palette:toggle', open: true });
  palette.showModal();
  paletteInput.focus();
  renderPalette();
}

function runPalette(index: number): void {
  const it = paletteItems[index];
  if (!it) return;
  palette.close();
  const a = it.action;
  if (a.kind === 'command') send(a.command);
  else if (a.action === 'settings') openSettings();
  else if (a.action === 'vault') openVault();
  else if (a.action === 'modules') openModules();
  else if (a.action === 'bookmark') bookmarkCurrent();
  else if (a.action === 'bookmarks-manager') openBookmarkManager();
  else if (a.action === 'history') openHistory();
  else if (a.action === 'reading') openReadingList();
  else openWorkspaceDialog();
}

palette.addEventListener('close', () => {
  send({ type: 'palette:toggle', open: false });
});
paletteInput.addEventListener('input', () => {
  paletteSel = 0;
  send({ type: 'palette:query', text: paletteInput.value.slice(0, 500) }); // histórico vem no próximo estado
  renderPalette();
});
$('#palette-btn').onclick = openPalette;
paletteInput.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const n = paletteItems.length;
    if (n) paletteSel = (paletteSel + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
    renderPalette();
  } else if (e.key === 'Enter') {
    e.preventDefault();
    runPalette(paletteSel);
  }
});

// ------------------------------------------------------------ diálogo de grupo

const groupDialog = $<HTMLDialogElement>('#group-dialog');
let editingGroup: GroupInfo | null = null;

$('#group-colors').replaceChildren(...GROUP_COLORS.map((c) => {
  const label = el('label', { className: 'swatch', title: c });
  label.style.background = c;
  label.appendChild(el('input', { type: 'radio', name: 'group-color', value: c }));
  return label;
}));

// O evento "editar grupo" pode chegar antes do estado que já tem o grupo novo:
// guarda o pedido e abre quando o grupo aparecer.
let pendingGroupEdit: string | null = null;

function openGroupDialog(groupId: string): void {
  const g = state?.groups.find((x) => x.id === groupId);
  if (!g) { pendingGroupEdit = groupId; return; }
  pendingGroupEdit = null;
  editingGroup = g;
  $<HTMLInputElement>('#group-name').value = g.name;
  for (const r of document.querySelectorAll<HTMLInputElement>('input[name="group-color"]')) r.checked = r.value === g.color;
  $<HTMLInputElement>('#group-saved').checked = g.saved;
  renderGroupPreview();
  groupDialog.showModal();
  $('#group-name').focus();
}

$('#group-cancel').onclick = () => groupDialog.close();
/** Prévia do grupo (etiqueta com a cor e o nome, e quantas abas tem) e o texto de "Recolher". */
function renderGroupPreview(): void {
  if (!editingGroup) return;
  const chip = $('#group-chip');
  chip.textContent = $<HTMLInputElement>('#group-name').value.trim() || 'Sem nome';
  chip.style.background = document.querySelector<HTMLInputElement>('input[name="group-color"]:checked')?.value ?? editingGroup.color;
  const id = editingGroup.id;
  const n = state?.tabs.filter((t) => t.groupId === id).length ?? 0;
  $('#group-count').textContent = n === 1 ? '1 aba' : `${n} abas`;
  $('#group-collapse').textContent = state?.groups.find((g) => g.id === id)?.collapsed ? 'Expandir' : 'Recolher';
}
$('#group-name').addEventListener('input', renderGroupPreview);
$('#group-colors').addEventListener('change', renderGroupPreview);
const groupAction = (fn: (id: string) => UiCommand) => () => {
  if (!editingGroup) return;
  send(fn(editingGroup.id));
  groupDialog.close();
};
$('#group-new-tab').onclick = groupAction((groupId) => ({ type: 'group:new-tab', groupId }));
$('#group-collapse').onclick = groupAction((groupId) => ({ type: 'group:collapse', groupId, collapsed: !state?.groups.find((g) => g.id === groupId)?.collapsed }));
$('#group-ungroup').onclick = groupAction((groupId) => ({ type: 'group:ungroup', groupId }));
$('#group-close').onclick = groupAction((groupId) => ({ type: 'group:close', groupId }));
$('#group-form').addEventListener('submit', () => {
  if (!editingGroup) return;
  const color = document.querySelector<HTMLInputElement>('input[name="group-color"]:checked')?.value ?? editingGroup.color;
  send({ type: 'group:update', groupId: editingGroup.id, name: $<HTMLInputElement>('#group-name').value.trim(), color });
  const saved = $<HTMLInputElement>('#group-saved').checked;
  if (saved !== editingGroup.saved) send({ type: 'group:save', groupId: editingGroup.id, saved });
});

// ------------------------------------------------------------ eventos

$('#add-workspace').onclick = () => openWorkspaceDialog();
$('#new-tab').onclick = () => send({ type: 'tab:new', end: true });
$('#win-min').onclick = () => send({ type: 'window:minimize' });
$('#win-max').onclick = () => send({ type: 'window:maximize' });
$('#win-close').onclick = () => send({ type: 'window:close' });
$('#back').onclick = () => send({ type: 'tab:back' });
$('#forward').onclick = () => send({ type: 'tab:forward' });
$('#reload').onclick = () => send({ type: 'tab:reload' });

const menuAt = (sel: string) => {
  const r = $(sel).getBoundingClientRect();
  return { x: Math.round(r.left), y: Math.round(r.bottom) };
};
$('#site-btn').onclick = () => send({ type: 'permission:menu', ...menuAt('#site-btn') });
$('#shield-btn').onclick = () => send({ type: 'privacy:menu', ...menuAt('#shield-btn') });
$('#key-btn').onclick = () => send({ type: 'vault:menu', ...menuAt('#key-btn') });

const answerPermission = (decision: PermissionDecision) => {
  const promptId = $('#permission-bar').dataset.promptId;
  if (!promptId) return;
  send({ type: 'permission:answer', promptId, decision, remember: $<HTMLInputElement>('#permission-remember').checked });
};
$('#permission-allow').onclick = () => answerPermission('allow');
$('#permission-deny').onclick = () => answerPermission('deny');

$('#update-primary').onclick = () => {
  $<HTMLButtonElement>('#update-primary').disabled = true;
  send({ type: $('#update-primary').dataset.action === 'install' ? 'update:install' : 'update:download' });
};
$('#update-later').onclick = () => { updateDismissed = true; $('#update-bar').hidden = true; };

// ------------------------------------------------------------ sugestões da barra
// O main busca no histórico, favoritos e abas do workspace e desenha a lista (por cima da
// página). Aqui: o texto digitado, a linha destacada pelas setas e o autocompletar.
const address = $<HTMLInputElement>('#address');
/** O que a pessoa digitou (sem o pedaço completado automaticamente). */
let addressTyped = '';
let suggestIndex = -1;
let suggestOpen = false;
/** Apagando (Backspace/Delete): não completar de novo o que acabou de ser apagado. */
let noInline = false;

const suggestions = () => (state?.addressSuggest && state.addressSuggest.text === addressTyped ? state.addressSuggest : null);
const askSuggestions = () => {
  const r = address.getBoundingClientRect();
  send({ type: 'address:suggest', text: addressTyped.slice(0, 500), x: Math.max(0, r.left), y: r.bottom + 2, width: r.width });
  suggestOpen = true;
};
const closeSuggestions = () => {
  suggestIndex = -1;
  if (!suggestOpen) return;
  suggestOpen = false;
  send({ type: 'address:close' });
};
/** Chegaram as sugestões: completa o domínio na própria barra, com o resto selecionado. */
const applyInline = () => {
  const inline = suggestions()?.inline;
  if (!inline || noInline || suggestIndex !== -1 || document.activeElement !== address) return;
  if (address.value !== addressTyped || address.selectionStart !== addressTyped.length) return;
  address.value = inline.text;
  address.setSelectionRange(addressTyped.length, inline.text.length);
};

address.addEventListener('input', (e) => {
  addressEdited = true;
  addressTyped = address.value;
  suggestIndex = -1;
  noInline = (e as InputEvent).inputType?.startsWith('delete') ?? false;
  if (addressTyped.trim()) askSuggestions();
  else closeSuggestions();
});
address.addEventListener('keydown', (e) => {
  const input = address;
  const list = suggestions()?.items ?? [];
  if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && suggestOpen && list.length) {
    e.preventDefault();
    const n = list.length;
    // -1 = o que foi digitado; desce até o fim e volta.
    suggestIndex = e.key === 'ArrowDown' ? (suggestIndex + 2) % (n + 1) - 1 : (suggestIndex + n + 1) % (n + 1) - 1;
    const item = suggestIndex >= 0 ? list[suggestIndex] : undefined;
    // Pesquisa mostra o texto (como no Opera); site mostra o endereço.
    input.value = !item ? addressTyped : item.kind === 'search' ? item.title : item.url;
    send({ type: 'address:select', index: suggestIndex });
  } else if (e.key === 'Enter') {
    const picked = suggestIndex >= 0 ? list[suggestIndex] : undefined;
    const inline = suggestions()?.inline;
    if (picked?.kind === 'tab' && picked.tabId) {
      closeSuggestions();
      addressEdited = false;
      input.blur();
      send({ type: 'tab:reveal', tabId: picked.tabId });
      return;
    }
    const url = picked ? picked.url
      : inline && input.value === inline.text && input.value !== addressTyped ? inline.url
      : normalizeUrl(input.value);
    if (!url) return;
    closeSuggestions();
    addressEdited = false;
    input.blur();
    send({ type: 'tab:navigate', url });
  } else if (e.key === 'Escape') {
    if (suggestOpen) {
      // Primeiro Esc: fecha a lista e volta ao que foi digitado.
      closeSuggestions();
      input.value = addressTyped;
      e.preventDefault();
      return;
    }
    const tab = state?.tabs.find((t) => t.id === state?.activeTabId);
    input.value = isHomeUrl(tab?.url) ? '' : tab?.url ?? '';
    addressEdited = false;
    input.blur();
    send({ type: 'tab:focus' });
  }
});
address.addEventListener('blur', () => { closeSuggestions(); render(); });

// ------------------------------------------------------------ barra lateral recolhida

const SIDE_KEY = 'apollo.sidebar';
const applySide = (collapsed: boolean) => document.body.classList.toggle('side-collapsed', collapsed);
applySide(localStorage.getItem(SIDE_KEY) === 'collapsed');
$('#side-toggle').onclick = () => {
  const collapsed = !document.body.classList.contains('side-collapsed');
  localStorage.setItem(SIDE_KEY, collapsed ? 'collapsed' : 'expanded');
  applySide(collapsed);
};

// ------------------------------------------------------------ funcionalidades (coluna da direita e "⋯")

/** Ordem do menu "⋯"; o id é o do botão sem "-btn". */
const FEATURES: { id: string; label: string; hint?: string }[] = [
  { id: 'ai', label: 'Painel de IA' },
  { id: 'notes', label: 'Notas deste site' },
  { id: 'focus', label: 'Modo foco' },
  { id: 'palette', label: 'Buscar abas e comandos', hint: 'Ctrl+K' },
  { id: 'reading-list', label: 'Ler depois' },
  { id: 'history', label: 'Histórico', hint: 'Ctrl+H' },
  { id: 'downloads', label: 'Downloads' },
  { id: 'memory', label: 'Monitor de memória', hint: 'Shift+Esc' },
  { id: 'capture', label: 'Capturar a página', hint: 'Ctrl+Shift+S' },
  { id: 'split', label: 'Tela dividida' },
];
const RAIL_KEY = 'apollo.rail';
const DEFAULT_PINNED = ['ai', 'notes', 'focus', 'palette', 'reading-list', 'history', 'memory'];
function pinnedFeatures(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RAIL_KEY) ?? 'null') as unknown;
    if (Array.isArray(v) && v.every((x) => typeof x === 'string')) return v as string[];
  } catch { /* padrão */ }
  return DEFAULT_PINNED;
}
const featureBtn = (id: string) => $(`#${id}-btn`);
function renderRail(): void {
  const pinned = new Set(pinnedFeatures());
  for (const f of FEATURES) featureBtn(f.id).hidden = !pinned.has(f.id);
}
/** Botão onde ancorar um menu: o da funcionalidade, se está na coluna; senão o "⋯". */
function railAnchor(btn: HTMLElement): HTMLElement {
  return btn.hidden ? $('#more-btn') : btn;
}
function openMoreMenu(): void {
  const pinned = new Set(pinnedFeatures());
  const r = $('#more-btn').getBoundingClientRect();
  send({ type: 'popover:show', menuId: 'features', x: Math.round(r.left - 8), y: Math.round(r.bottom), side: 'left', align: 'bottom', title: 'Funcionalidades',
    items: FEATURES.map((f) => {
      const d = featureBtn(f.id).querySelector('path')?.getAttribute('d') ?? '';
      return { id: f.id, label: f.label, ...(f.hint ? { hint: f.hint } : {}), ...(d ? { icon: { kind: 'svg' as const, d } } : {}), toggle: pinned.has(f.id) };
    }) });
}
let moreOpen = false;
$('#more-btn').onclick = () => {
  if (moreOpen) { send({ type: 'popover:hide' }); return; }
  moreOpen = true;
  $('#more-btn').classList.add('on');
  openMoreMenu();
};
$('#capture-btn').onclick = () => send({ type: 'capture:start' });
$('#split-btn').onclick = () => {
  if (!state) return;
  const s = state;
  const active = s.tabs.find((t) => t.id === s.activeTabId);
  if (!active) return;
  // Na tela dividida: põe mais uma aba (até 4); cheia, sai.
  const sp = s.split && s.split.tabs.includes(active.id) ? s.split : null;
  if (sp && sp.tabs.length >= SPLIT_MAX) return send({ type: 'split:close' });
  const next = splitCandidate(s, active.id, sp?.tabs ?? []);
  if (next) send({ type: 'split:open', tabId: next });
  else if (sp) send({ type: 'split:close' });
};
renderRail();

function onPopoverPick(ev: Extract<UiEvent, { type: 'popover-pick' }>): void {
  if (ev.menuId === 'features') {
    if (!ev.itemId) { moreOpen = false; $('#more-btn').classList.remove('on'); return; }
    if (ev.action === 'toggle') {
      const pinned = new Set(pinnedFeatures());
      if (pinned.has(ev.itemId)) pinned.delete(ev.itemId); else pinned.add(ev.itemId);
      localStorage.setItem(RAIL_KEY, JSON.stringify(FEATURES.map((f) => f.id).filter((id) => pinned.has(id))));
      renderRail();
      openMoreMenu();
      return;
    }
    moreOpen = false;
    $('#more-btn').classList.remove('on');
    if (FEATURES.some((f) => f.id === ev.itemId)) featureBtn(ev.itemId).click();
    return;
  }
  if (ev.menuId.startsWith('folder:') && ev.itemId && state) {
    const b = state.bookmarks.find((x) => x.id === ev.itemId);
    if (!b) return;
    if (b.folder) {
      const anchor = document.querySelector<HTMLElement>(`#bookmark-items [data-bookmark-id="${ev.menuId.slice(7)}"]`) ?? $('#bookmark-items');
      openFolderMenu(b.id, anchor);
    } else send({ type: 'bookmark:open', bookmarkId: b.id, newTab: ev.newTab });
  }
}

// ------------------------------------------------------------ diálogos × página nativa
// A página é desenhada pelo processo principal POR CIMA desta interface: enquanto houver
// QUALQUER diálogo aberto, ela fica escondida. Regra única (observa o atributo "open").
// Regressão: cada diálogo avisava sozinho; ao trocar de um diálogo para outro, o aviso
// "fechou" chegava depois do "abriu" e a página cobria o diálogo novo (tela escura).
let overlayShown = false;
// A página de configurações também cobre a área da página do site.
const syncOverlay = () => {
  const open = document.querySelector('dialog[open]') !== null || !$('#settings-page').hidden;
  if (open === overlayShown) return;
  overlayShown = open;
  send({ type: 'layout:overlay', open });
  // Fechou: a página nativa volta por cima; a foto sai logo depois (sem piscar o vazio).
  if (!open) setTimeout(() => { if (!overlayShown) $('#page-shots').replaceChildren(); }, 200);
};

/** Fotos das páginas no lugar delas, desfocadas atrás da janela aberta (o desfoque é do ::backdrop). */
async function showPageShots(token: number, shots: PageShot[]): Promise<void> {
  const imgs = shots.map((s) => {
    const img = el('img', { src: s.url, alt: '' });
    Object.assign(img.style, { left: `${s.x}px`, top: `${s.y}px`, width: `${s.width}px`, height: `${s.height}px` });
    return img;
  });
  await Promise.all(imgs.map((i) => i.decode().catch(() => {})));
  if (!overlayShown) return; // a janela já fechou
  $('#page-shots').replaceChildren(...imgs);
  // Dois quadros: a foto já está pintada quando a página nativa sumir.
  requestAnimationFrame(() => requestAnimationFrame(() => send({ type: 'layout:shot-shown', token })));
}
const dialogObserver = new MutationObserver(syncOverlay);
for (const d of document.querySelectorAll('dialog')) dialogObserver.observe(d, { attributes: true, attributeFilter: ['open'] });

window.apollo.onState((next) => {
  // Trocou de site: fecha o painel de permissões.
  state = next;
  render();
  applyInline();
  if (pendingGroupEdit) openGroupDialog(pendingGroupEdit);
});

window.apollo.onEvent((event) => {
  if (event.type === 'drag-holes') {
    // Regressão: a parte de um botão das janelas flutuantes sobre a barra de cima virava "arrastar a
    // janela" e não recebia o clique. Um buraco sem arrastar sobre cada uma.
    $('#drag-holes').replaceChildren(...event.rects.map((r) => {
      const d = el('div');
      Object.assign(d.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.width}px`, height: `${r.height}px` });
      return d;
    }));
  } else if (event.type === 'page-shot') {
    void showPageShots(event.token, event.shots);
  } else if (event.type === 'open-palette') {
    openPalette();
  } else if (event.type === 'open-totp-list') {
    openTotpList();
  } else if (event.type === 'totp-codes') {
    if (totpDialog.open) { totpItems = event.items; renderTotpList(); }
  } else if (event.type === 'open-vault') {
    openVault(); // já aberta: só leva o cursor para o campo
  } else if (event.type === 'open-find') {
    openFind();
  } else if (event.type === 'edit-bookmark') {
    openBookmarkDialog(event.bookmarkId);
  } else if (event.type === 'new-bookmark-folder') {
    openNewFolderDialog(event.parentId);
  } else if (event.type === 'manage-bookmarks') {
    openBookmarkManager();
  } else if (event.type === 'open-history') {
    if (!historyDialog.open) openHistory();
  } else if (event.type === 'edit-group') {
    openGroupDialog(event.groupId);
  } else if (event.type === 'open-settings') {
    if (SETTINGS_SECTIONS.includes(event.section as SettingsSection)) openSettings(event.section as SettingsSection);
  } else if (event.type === 'speech-audio') {
    playSpeech(event.id, event.index, event.samples, event.sampleRate);
  } else if (event.type === 'popover-pick') {
    onPopoverPick(event);
  } else if (event.type === 'capture-image') {
    captureImg.src = event.dataUrl;
    clearCaptureSelection();
  } else if (event.type === 'focus-address') {
    const input = $<HTMLInputElement>('#address');
    input.focus();
    input.select();
  }
});

sendBounds();
