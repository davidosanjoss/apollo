// Paleta de comandos: busca tolerante e montagem dos itens (puro, testável).
import type { UiCommand, UiState } from '../shared/types';
import { duplicateTabIds } from '../shared/duplicates';
import { VIDEO_GAINS, VIDEO_RATES, gainLabel, rateLabel } from '../shared/video';

export type PaletteAction =
  | { kind: 'command'; command: UiCommand }
  | { kind: 'ui'; action: 'settings' | 'vault' | 'new-workspace' | 'modules' | 'bookmark' | 'bookmarks-manager' | 'history' | 'reading' };

export interface PaletteItem {
  id: string;
  title: string;
  /** Texto menor (URL, workspace…). */
  detail: string;
  group: 'Abas' | 'Favoritos' | 'Histórico' | 'Workspaces' | 'Painéis' | 'Ações' | 'Abrir';
  action: PaletteAction;
  /** Já filtrado pela busca em outro lugar (histórico: palavras em qualquer ordem): nunca descartar. */
  prematched?: boolean;
}

import { fold } from '../shared/text';
import { folderPath } from './bookmark-tree';
export { fold };

/**
 * Pontua `text` para a busca `query` (letras em ordem, não precisam ser contíguas).
 * null = não casa. Mais pontos para começo de palavra, sequências e casamento no início.
 */
export function fuzzyScore(query: string, text: string): number | null {
  const q = fold(query).replace(/\s+/g, '');
  if (!q) return 0;
  const t = fold(text);
  let score = 0;
  let ti = 0;
  let prev = -2;
  for (const ch of q) {
    const i = t.indexOf(ch, ti);
    if (i < 0) return null;
    const wordStart = i === 0 || /[\s/.\-_:]/.test(t[i - 1]);
    score += 1 + (wordStart ? 6 : 0) + (i === prev + 1 ? 4 : 0) - Math.min(i - ti, 5) * 0.2;
    prev = i;
    ti = i + 1;
  }
  if (t.startsWith(fold(query).trim())) score += 10;
  return score;
}

/** Filtra e ordena: melhor pontuação primeiro; empate mantém a ordem original (grupos). */
export function rank(items: PaletteItem[], query: string): PaletteItem[] {
  if (!query.trim()) return items;
  return items
    .map((item, i) => {
      let s = Math.max(fuzzyScore(query, item.title) ?? -Infinity, (fuzzyScore(query, item.detail) ?? -Infinity) - 3);
      if (item.prematched && s === -Infinity) s = 0; // casou por palavras, fora de ordem
      return { item, i, s };
    })
    .filter((x) => x.s > -Infinity)
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.item);
}

// ------------------------------------------------------------ itens

export interface PaletteContext {
  state: UiState;
  query: string;
  /** URL que a busca vira (ou pesquisa); null se vazia. */
  openUrl: string | null;
}

/** URL para exibir: sem esquema e com caracteres decodificados ("%20" → espaço). */
export function readableUrl(url: string): string {
  let u = url.replace(/^https?:\/\//, '');
  try { u = decodeURI(u); } catch { /* URL malformada: mostra como está */ }
  return u;
}

/** Próxima aba para a tela dividida: a vizinha mais próxima da ativa que ainda não está nela. */
export function splitCandidate(s: Pick<UiState, 'tabs'>, activeId: string, taken: string[]): string | null {
  const i = s.tabs.findIndex((t) => t.id === activeId);
  const free = (t: { id: string }) => t.id !== activeId && !taken.includes(t.id);
  // Primeiro a anterior (como sempre foi), depois as seguintes, depois as de antes.
  const order = [s.tabs[i - 1], ...s.tabs.slice(i + 1), ...s.tabs.slice(0, Math.max(0, i - 1)).reverse()];
  return order.find((t) => t && free(t))?.id ?? null;
}

export function buildItems({ state: s, query, openUrl }: PaletteContext): PaletteItem[] {
  const active = s.tabs.find((t) => t.id === s.activeTabId) ?? null;
  const wsName = new Map(s.workspaces.map((w) => [w.id, w.name]));
  const cmd = (command: UiCommand): PaletteAction => ({ kind: 'command', command });
  const items: PaletteItem[] = [];

  items.push(...(s.paletteTabs ?? [])
    .filter((t) => t.id !== s.activeTabId)
    .map((t): PaletteItem => ({
      id: `tab:${t.id}`, title: t.title || t.url, group: 'Abas',
      detail: `${wsName.get(t.workspaceId) ?? ''} · ${readableUrl(t.url)}`,
      action: cmd({ type: 'tab:reveal', tabId: t.id }),
    })));

  const bms = s.bookmarks ?? [];
  items.push(...bms.filter((b) => !b.folder).map((b): PaletteItem => ({
    id: `bm:${b.id}`, title: b.title, group: 'Favoritos',
    detail: [...folderPath(bms, b.id), readableUrl(b.url)].join(' › '),
    action: cmd({ type: 'bookmark:open', bookmarkId: b.id }),
  })));

  // Histórico (já filtrado pelo main com o que foi digitado). Sem repetir abas abertas e favoritos.
  // Abre na própria aba se ela estiver na página inicial, senão numa nova.
  const shown = new Set([...(s.paletteTabs ?? []).map((t) => t.url), ...(s.bookmarks ?? []).map((b) => b.url)]);
  const onHome = Boolean(active && active.url.startsWith('apollo://home') && !active.live);
  items.push(...(s.paletteHistory ?? []).filter((h) => !shown.has(h.url)).map((h): PaletteItem => ({
    id: `hist:${h.url}`, title: h.title || readableUrl(h.url), detail: readableUrl(h.url), group: 'Histórico', prematched: true,
    action: cmd(onHome ? { type: 'tab:navigate', url: h.url } : { type: 'tab:new', url: h.url }),
  })));

  items.push(...s.workspaces.filter((w) => w.id !== s.activeWorkspaceId).map((w): PaletteItem => ({
    id: `ws:${w.id}`, title: `Ir para o workspace ${w.name}`, detail: w.temporary ? 'temporário' : '', group: 'Workspaces',
    action: cmd({ type: 'workspace:switch', workspaceId: w.id }),
  })));

  items.push(...(s.panels ?? []).map((p): PaletteItem => ({
    id: `panel:${p.id}`, title: `${p.id === s.activePanelId ? 'Fechar o painel' : 'Painel'}: ${p.title || readableUrl(p.url)}`,
    detail: wsName.get(p.workspaceId) ?? '', group: 'Painéis', action: cmd({ type: 'panel:toggle', panelId: p.id }),
  })));

  const a = (id: string, title: string, action: PaletteAction, detail = '') => items.push({ id: `act:${id}`, title, detail, group: 'Ações', action });
  a('new-tab', 'Nova aba', cmd({ type: 'tab:new' }), 'Ctrl+T');
  a('incognito', 'Nova aba anônima', cmd({ type: 'incognito:new' }), 'Ctrl+Shift+N');
  a('reopen', 'Reabrir aba fechada', cmd({ type: 'tab:reopen' }), 'Ctrl+Shift+T');
  if (active) {
    a('pin', active.pinned ? 'Desafixar esta aba' : 'Fixar esta aba', cmd({ type: 'tab:pin', tabId: active.id, pinned: !active.pinned }));
    a('duplicate', 'Duplicar esta aba', cmd({ type: 'tab:duplicate', tabId: active.id }));
    a('group', 'Adicionar esta aba a um novo grupo', cmd({ type: 'group:create', tabId: active.id }));
    a('close', 'Fechar esta aba', cmd({ type: 'tab:close', tabId: active.id }), 'Ctrl+W');
    a('hibernate-others', 'Hibernar as outras abas', cmd({ type: 'tab:hibernate-others', tabId: active.id }));
    if (!active.url.startsWith('apollo:')) a('mini', 'Abrir esta aba em mini janela (sempre por cima)', cmd({ type: 'tab:mini', tabId: active.id }));
    a('mute', active.muted ? 'Reativar o som desta aba' : 'Silenciar esta aba', cmd({ type: 'tab:mute', tabId: active.id, muted: !active.muted }), 'Ctrl+M');
  }
  // Som de todas as abas (todos os workspaces); só aparece quando há o que silenciar ou reativar.
  if (s.tabs.some((t) => t.audible && !t.muted)) a('mute-all', 'Silenciar todas as abas', cmd({ type: 'tabs:mute-all', muted: true }));
  if (s.tabs.some((t) => t.muted)) a('unmute-all', 'Reativar o som de todas as abas', cmd({ type: 'tabs:mute-all', muted: false }));
  // Vídeo na aba (também com ele flutuando): velocidade e volume, como nos controles sobre o vídeo.
  if (s.pip.available) {
    for (const r of VIDEO_RATES) a(`video-rate-${r}`, `Velocidade do vídeo: ${rateLabel(r)}`, cmd({ type: 'video:rate', rate: r }));
    for (const g of VIDEO_GAINS) a(`video-volume-${g}`, `Volume do vídeo: ${gainLabel(g)}`, cmd({ type: 'video:volume', gain: g }), g > 1 ? 'reforço' : '');
  }
  // Sites como aplicativo: instalar o da aba; abrir os instalados.
  if (active && /^https?:/i.test(active.url)) a('install-app', 'Instalar este site como aplicativo', cmd({ type: 'app:install', tabId: active.id }));
  for (const w of s.webApps ?? []) a(`app-${w.id}`, `Aplicativo: ${w.name}`, cmd({ type: 'app:open', appId: w.id }), readableUrl(w.url));
  // Esconder o que incomoda na página (só em sites).
  if (typeof s.hiddenElements === 'number') {
    a('pick-element', 'Esconder um elemento da página…', cmd({ type: 'page:pick-element' }));
    if (s.hiddenElements > 0) a('unhide-elements', `Mostrar de novo os elementos escondidos (${s.hiddenElements})`, cmd({ type: 'page:unhide-elements' }));
  }
  const dups = duplicateTabIds(s.tabs, s.activeTabId).length;
  if (dups) a('close-duplicates', `Fechar abas duplicadas (${dups})`, cmd({ type: 'tabs:close-duplicates' }));
  if (active && !active.url.startsWith('apollo:')) {
    a('bookmark', s.activeBookmarkId ? 'Editar o favorito desta página' : 'Adicionar esta página aos favoritos',
      { kind: 'ui', action: 'bookmark' }, 'Ctrl+D');
  }
  if (active && /^https?:/i.test(active.url)) {
    a('read-later', s.readingSaved ? 'Tirar da lista "Ler depois"' : 'Ler depois (guardar esta página)', cmd({ type: 'reading:toggle' }));
    a('qr', 'QR code desta página (abrir no celular)', cmd({ type: 'qr:show' }));
  }
  if (active?.live && /^(https?|file):/i.test(active.url)) {
    a('capture', 'Capturar página (imagem)', cmd({ type: 'capture:start' }), 'Ctrl+Shift+S');
    a('ai-page', 'Perguntar à IA sobre esta página', cmd({ type: 'ai:attach-page' }));
  }
  a('ai', s.ai?.open ? 'Fechar o painel de IA' : 'Painel de IA (Claude, ChatGPT, Gemini)', cmd({ type: 'ai:toggle' }));
  for (const x of s.ai?.assistants ?? []) {
    if (!(s.ai.open && x.id === s.ai.assistant)) a(`ai-${x.id}`, `Painel de IA: ${x.id === 'api' ? 'conversa com chave de API' : x.name}`, cmd({ type: 'ai:assistant', assistant: x.id }));
  }
  if (s.focus?.active) a('focus-stop', s.focus.reason === 'schedule' ? 'Modo foco: desligar até o fim do horário' : 'Desligar o modo foco', cmd({ type: 'focus:stop' }));
  else if (s.focus) {
    a('focus-25', 'Modo foco por 25 minutos (bloqueia os sites que distraem)', cmd({ type: 'focus:start', minutes: 25 }));
    a('focus-60', 'Modo foco por 1 hora', cmd({ type: 'focus:start', minutes: 60 }));
    a('focus-on', 'Modo foco até desligar', cmd({ type: 'focus:start', minutes: null }));
  }
  if (s.notes) a('notes', s.notes.open ? 'Fechar as notas' : s.notes.site ? `Notas de ${s.notes.site}` : 'Notas por site', cmd({ type: 'notes:toggle' }));
  if (s.translate && s.translate.status !== 'downloading' && s.translate.status !== 'translating') {
    a('translate', s.translate.status === 'translated' ? 'Mostrar a página original (sem tradução)' : `Traduzir esta página do ${s.translate.fromName} para o ${s.translate.toName}`,
      cmd(s.translate.status === 'translated' ? { type: 'translate:restore' } : { type: 'translate:page' }));
  }
  if (s.darkSite) a('dark', s.darkSite.on ? `Desligar o modo escuro em ${s.darkSite.site}` : `Modo escuro em ${s.darkSite.site}`, cmd({ type: 'dark:toggle' }));
  a('reading-list', 'Lista "Ler depois"', { kind: 'ui', action: 'reading' });
  a('fullscreen', s.fullscreen === 'window' ? 'Sair da tela cheia' : 'Tela cheia', cmd({ type: 'view:fullscreen' }), 'F11');
  const sp = active && s.split?.tabs.includes(active.id) ? s.split : null;
  if (active && sp) {
    a('split-swap', sp.tabs.length === 2 ? 'Tela dividida: trocar os lados' : 'Tela dividida: inverter a ordem', cmd({ type: 'split:swap' }));
    if (sp.tabs.length >= 3) {
      a('split-layout', sp.layout === 'grid' ? 'Tela dividida: organizar em colunas' : 'Tela dividida: organizar em grade',
        cmd({ type: 'split:layout', layout: sp.layout === 'grid' ? 'columns' : 'grid' }));
    }
    // Mais uma aba (até 4), sem repetir as que já estão.
    if (sp.tabs.length < 4) {
      for (const t of s.tabs.filter((x) => !sp.tabs.includes(x.id))) {
        a(`split-add-${t.id}`, `Tela dividida: adicionar "${t.title || readableUrl(t.url)}"`, cmd({ type: 'split:open', tabId: t.id }));
      }
    }
    a('split-remove', 'Tirar esta aba da tela dividida', cmd({ type: 'split:remove', tabId: active.id }));
    a('split-close', 'Sair da tela dividida', cmd({ type: 'split:close' }));
  } else if (active && s.tabs.length > 1) {
    // Com a aba vizinha (a anterior; se for a primeira, a seguinte).
    const other = s.tabs.find((t) => t.id === splitCandidate(s, active.id, []))!;
    a('split-open', `Dividir a tela com "${other.title || readableUrl(other.url)}"`, cmd({ type: 'split:open', tabId: other.id }));
  }
  if (s.reader?.available) a('reader', s.reader.active ? 'Sair do modo leitura' : 'Modo leitura', cmd({ type: 'reader:toggle' }), 'F9');
  if (s.speech) {
    a('speech-stop', 'Parar a leitura em voz alta', cmd({ type: 'speech:stop' }), 'Ctrl+Shift+U');
    if (s.speech.status === 'paused') a('speech-resume', 'Continuar a leitura em voz alta', cmd({ type: 'speech:resume' }));
    else if (s.speech.status === 'playing') a('speech-pause', 'Pausar a leitura em voz alta', cmd({ type: 'speech:pause' }));
  } else if (active?.live && /^(https?|file):/i.test(active.url)) a('speech', 'Ler a página em voz alta', cmd({ type: 'speech:start' }), 'Ctrl+Shift+U');
  if (s.pip?.available) a('pip', s.pip.active ? 'Fechar o vídeo flutuante' : 'Vídeo flutuante (picture-in-picture)', cmd({ type: 'tab:pip' }));
  if (active?.live) {
    a('print', 'Imprimir esta página', cmd({ type: 'tab:print' }), 'Ctrl+P');
    a('devtools', 'Ferramentas do desenvolvedor', cmd({ type: 'tab:devtools' }), 'F12');
    a('zoom-in', 'Aumentar o zoom', cmd({ type: 'zoom:set', dir: 'in' }), 'Ctrl+=');
    a('zoom-out', 'Diminuir o zoom', cmd({ type: 'zoom:set', dir: 'out' }), 'Ctrl+-');
    if (s.zoom !== 100) a('zoom-reset', `Voltar o zoom a 100% (está em ${s.zoom}%)`, cmd({ type: 'zoom:set', dir: 'reset' }), 'Ctrl+0');
  }
  a('bookmarks-manager', 'Gerenciar favoritos (pastas)', { kind: 'ui', action: 'bookmarks-manager' });
  a('bookmark-bar', s.settings?.bookmarkBar === false ? 'Mostrar os favoritos na barra lateral' : 'Esconder os favoritos da barra lateral',
    cmd({ type: 'settings:bookmark-bar', show: s.settings?.bookmarkBar === false }), 'Ctrl+Shift+B');
  a('history', 'Histórico', { kind: 'ui', action: 'history' }, 'Ctrl+H');
  a('memory', s.memory ? 'Fechar o monitor de memória' : 'Monitor de memória', cmd({ type: 'memory:toggle', open: !s.memory }), 'Shift+Esc');
  if (s.sitePrivacy) {
    a('pause', s.sitePrivacy.tabPaused ? 'Retomar a proteção nesta aba' : 'Pausar a proteção nesta aba',
      cmd({ type: 'privacy:pause-tab', paused: !s.sitePrivacy.tabPaused }));
  }
  if (s.vault.status === 'unlocked') {
    if (s.vaultSite?.count) a('autofill', 'Bitwarden: preencher login', cmd({ type: 'vault:autofill' }), 'Ctrl+Shift+L');
    a('vault-lock', 'Bitwarden: bloquear o cofre', cmd({ type: 'vault:lock' }));
  } else {
    a('vault-open', s.vault.status === 'locked' ? 'Bitwarden: desbloquear o cofre' : 'Bitwarden: conectar', { kind: 'ui', action: 'vault' });
  }
  a('generate', 'Gerar senha e copiar', cmd({ type: 'vault:generate', fill: false }));
  a('new-ws', 'Novo workspace', { kind: 'ui', action: 'new-workspace' });
  a('settings', 'Configurações', { kind: 'ui', action: 'settings' });
  a('modules', 'Módulos e personalizações', { kind: 'ui', action: 'modules' });

  const ranked = rank(items, query);
  // Endereço/pesquisa digitado: sempre disponível, no topo se nada casar bem.
  if (openUrl && query.trim()) {
    const open: PaletteItem = { id: 'open', title: `Abrir ${query.trim()}`, detail: openUrl, group: 'Abrir',
      action: cmd({ type: 'tab:new', url: openUrl }) };
    return ranked.length && (fuzzyScore(query, ranked[0].title) ?? 0) > 20 ? [...ranked, open] : [open, ...ranked];
  }
  return ranked;
}
