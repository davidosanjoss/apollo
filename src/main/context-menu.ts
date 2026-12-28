// Menu de contexto das páginas (botão direito): decide os itens a partir do que foi
// clicado. Puro (sem Electron), para ser testável; o Browser executa as ações.
import { SEARCH_URL } from '../shared/url';

/** O subconjunto de Electron.ContextMenuParams que o menu usa. */
export interface ContextInfo {
  linkURL: string;
  linkText: string;
  srcURL: string;
  mediaType: 'none' | 'image' | 'audio' | 'video' | 'canvas' | 'file' | 'plugin';
  selectionText: string;
  isEditable: boolean;
  misspelledWord: string;
  dictionarySuggestions: string[];
  editFlags: { canUndo: boolean; canRedo: boolean; canCut: boolean; canCopy: boolean; canPaste: boolean; canSelectAll: boolean };
  /** Campo de senha (para o Bitwarden). */
  formControlType?: string;
}

export interface ContextState {
  canGoBack: boolean;
  canGoForward: boolean;
  /** Cofre do Bitwarden desbloqueado. */
  vaultUnlocked: boolean;
  /** O cofre tem cartões ou endereços (identidades). */
  hasWallet?: boolean;
  /** Modo escuro forçado no site da página (null = não é um site: página interna). */
  darkOn?: boolean | null;
  /** Elementos escondidos pelo usuário no site da página. */
  hiddenCount?: number;
  /** Clique na aba ativa (não num painel): dá para perguntar à IA e capturar. */
  tab?: boolean;
}

export type ContextAction =
  | { kind: 'open-link'; url: string; background: boolean }
  | { kind: 'open-incognito'; url: string }
  | { kind: 'copy-text'; text: string }
  | { kind: 'copy-image' }
  | { kind: 'save-url'; url: string }
  | { kind: 'search'; url: string }
  | { kind: 'replace-misspelling'; word: string }
  | { kind: 'add-to-dictionary'; word: string }
  | { kind: 'edit'; op: 'undo' | 'redo' | 'cut' | 'copy' | 'paste' | 'pasteAndMatchStyle' | 'selectAll' }
  | { kind: 'nav'; op: 'back' | 'forward' | 'reload' }
  | { kind: 'view-source' }
  | { kind: 'print' }
  | { kind: 'pip' }
  | { kind: 'inspect' }
  | { kind: 'vault'; op: 'autofill' | 'generate' | 'wallet' }
  | { kind: 'read-later'; url: string; title: string }
  | { kind: 'dark' }
  | { kind: 'qr' }
  | { kind: 'ai-page' }
  | { kind: 'ai-selection'; text: string }
  | { kind: 'capture' }
  | { kind: 'pick-element' }
  | { kind: 'preview'; url: string }
  | { kind: 'unhide-elements' }
  | { kind: 'speak'; text: string | null };

export type ContextItem =
  | { type: 'item'; label: string; action: ContextAction; enabled?: boolean }
  | { type: 'separator' };

const NAVIGABLE = /^(https?|file|data|blob):/i;
const SHORT = 32;
/** Rótulo curto da seleção: "Pesquisar no Google por “…”". */
export const shorten = (text: string) => {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > SHORT ? `${t.slice(0, SHORT - 1)}…` : t;
};

export function buildContextMenu(p: ContextInfo, s: ContextState): ContextItem[] {
  const groups: ContextItem[][] = [];
  const item = (label: string, action: ContextAction, enabled = true): ContextItem => ({ type: 'item', label, action, enabled });

  // Corretor: sugestões primeiro (como no Chrome).
  if (p.isEditable && p.misspelledWord) {
    const g = p.dictionarySuggestions.slice(0, 5).map((w) => item(w, { kind: 'replace-misspelling', word: w }));
    if (!g.length) g.push(item('Sem sugestões', { kind: 'replace-misspelling', word: p.misspelledWord }, false));
    g.push(item(`Adicionar “${shorten(p.misspelledWord)}” ao dicionário`, { kind: 'add-to-dictionary', word: p.misspelledWord }));
    groups.push(g);
  }

  if (p.linkURL && NAVIGABLE.test(p.linkURL)) {
    groups.push([
      item('Abrir link em nova aba', { kind: 'open-link', url: p.linkURL, background: false }),
      item('Abrir link em segundo plano', { kind: 'open-link', url: p.linkURL, background: true }),
      ...(/^https?:/i.test(p.linkURL) ? [item('Abrir link em aba anônima', { kind: 'open-incognito', url: p.linkURL })] : []),
      ...(/^https?:/i.test(p.linkURL) ? [item('Prévia do link (Shift+Alt+clique)', { kind: 'preview', url: p.linkURL })] : []),
      ...(/^https?:/i.test(p.linkURL) ? [item('Ler depois', { kind: 'read-later', url: p.linkURL, title: p.linkText.trim() })] : []),
      item('Copiar endereço do link', { kind: 'copy-text', text: p.linkURL }),
      ...(p.linkText.trim() && !p.selectionText ? [item('Copiar texto do link', { kind: 'copy-text', text: p.linkText.trim() })] : []),
      item('Salvar link como…', { kind: 'save-url', url: p.linkURL }),
    ]);
  }

  if (p.mediaType === 'image' && p.srcURL) {
    groups.push([
      item('Abrir imagem em nova aba', { kind: 'open-link', url: p.srcURL, background: false }),
      item('Copiar imagem', { kind: 'copy-image' }),
      item('Copiar endereço da imagem', { kind: 'copy-text', text: p.srcURL }),
      item('Salvar imagem como…', { kind: 'save-url', url: p.srcURL }),
    ]);
  } else if (p.mediaType === 'video') {
    // Vídeo flutuante vale até para streaming (blob:), como YouTube e Netflix.
    groups.push([item('Vídeo flutuante (picture-in-picture)', { kind: 'pip' })]);
  }
  if ((p.mediaType === 'video' || p.mediaType === 'audio') && p.srcURL && NAVIGABLE.test(p.srcURL) && !p.srcURL.startsWith('blob:')) {
    const what = p.mediaType === 'video' ? 'vídeo' : 'áudio';
    groups.push([
      item(`Abrir ${what} em nova aba`, { kind: 'open-link', url: p.srcURL, background: false }),
      item(`Copiar endereço do ${what}`, { kind: 'copy-text', text: p.srcURL }),
      item(`Salvar ${what} como…`, { kind: 'save-url', url: p.srcURL }),
    ]);
  }

  if (p.isEditable) {
    const f = p.editFlags;
    groups.push([
      item('Desfazer', { kind: 'edit', op: 'undo' }, f.canUndo),
      item('Refazer', { kind: 'edit', op: 'redo' }, f.canRedo),
    ], [
      item('Recortar', { kind: 'edit', op: 'cut' }, f.canCut),
      item('Copiar', { kind: 'edit', op: 'copy' }, f.canCopy),
      item('Colar', { kind: 'edit', op: 'paste' }, f.canPaste),
      item('Colar sem formatação', { kind: 'edit', op: 'pasteAndMatchStyle' }, f.canPaste),
      item('Selecionar tudo', { kind: 'edit', op: 'selectAll' }, f.canSelectAll),
    ]);
    if (s.vaultUnlocked) {
      groups.push([
        item('Bitwarden: preencher login', { kind: 'vault', op: 'autofill' }),
        ...(s.hasWallet ? [item('Bitwarden: cartão ou endereço…', { kind: 'vault', op: 'wallet' })] : []),
        ...(p.formControlType === 'input-password' ? [item('Bitwarden: gerar senha aqui', { kind: 'vault', op: 'generate' })] : []),
      ]);
    }
  } else if (p.selectionText.trim()) {
    groups.push([item('Copiar', { kind: 'edit', op: 'copy' })]);
  }

  if (p.selectionText.trim()) {
    const text = p.selectionText.trim();
    groups.push([
      item(`Pesquisar no Google por “${shorten(text)}”`, { kind: 'search', url: SEARCH_URL + encodeURIComponent(text) }),
      ...(s.tab ? [item('Perguntar à IA sobre o trecho', { kind: 'ai-selection', text }), item('Ler o trecho em voz alta', { kind: 'speak', text })] : []),
    ]);
  }

  // Clique na página em si (nada específico): navegação.
  if (!groups.length) {
    groups.push([
      item('Voltar', { kind: 'nav', op: 'back' }, s.canGoBack),
      item('Avançar', { kind: 'nav', op: 'forward' }, s.canGoForward),
      item('Recarregar', { kind: 'nav', op: 'reload' }),
    ], [
      ...(typeof s.darkOn === 'boolean' ? [
        item(s.darkOn ? 'Desligar o modo escuro neste site' : 'Modo escuro neste site', { kind: 'dark' }),
        item('QR code desta página (abrir no celular)', { kind: 'qr' }),
        ...(s.tab ? [
          item('Capturar página…', { kind: 'capture' }),
          item('Perguntar à IA sobre esta página', { kind: 'ai-page' }),
          item('Ler a página em voz alta', { kind: 'speak', text: null }),
        ] : []),
      ] : []),
      item('Imprimir…', { kind: 'print' }),
      item('Ver código-fonte', { kind: 'view-source' }),
    ]);
  }

  // Esconder o que incomoda (qualquer lugar da página de um site, na aba).
  if (s.tab && typeof s.darkOn === 'boolean') {
    groups.push([
      item('Esconder um elemento…', { kind: 'pick-element' }),
      ...(s.hiddenCount ? [item(`Mostrar de novo os elementos escondidos (${s.hiddenCount})`, { kind: 'unhide-elements' })] : []),
    ]);
  }
  groups.push([item('Inspecionar', { kind: 'inspect' })]);
  return groups.flatMap((g, i) => (i ? [{ type: 'separator' } as ContextItem, ...g] : g));
}
