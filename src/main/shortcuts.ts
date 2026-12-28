// Atalhos de teclado do navegador. Funcionam com o foco em qualquer aba ou na UI.
// Só depende do formato de `Input` do Electron, para ser testável sem Electron.
export interface KeyInput {
  type: string;
  key: string;
  control: boolean;
  meta: boolean;
  shift: boolean;
  alt: boolean;
}

export type ShortcutAction =
  | 'new-tab' | 'incognito-tab' | 'reopen-tab' | 'close-tab' | 'focus-address' | 'reload' | 'back' | 'forward'
  | 'next-tab' | 'prev-tab' | 'memory-monitor' | 'autofill' | 'palette' | 'bookmark' | 'find' | 'find-next' | 'find-prev'
  | 'zoom-in' | 'zoom-out' | 'zoom-reset' | 'print' | 'fullscreen' | 'devtools' | 'bookmark-bar' | 'history' | 'reader' | 'capture' | 'speech' | 'mute-tab'
  | `workspace-${number}`;

/**
 * Atalhos que a página pode usar primeiro (como no Chrome): ela recebe a tecla; se não
 * tratar (preventDefault), o Apollo age. Ex.: Ctrl+R num terminal web pesquisa o histórico
 * de comandos em vez de recarregar. Os outros (Ctrl+T, Ctrl+W, Ctrl+Tab, Ctrl+1…9…) são
 * do navegador e nunca chegam à página.
 */
export const PAGE_FIRST = new Set<ShortcutAction>([
  'reload', 'find', 'find-next', 'find-prev', 'print', 'zoom-in', 'zoom-out', 'zoom-reset',
  'bookmark', 'bookmark-bar', 'history', 'palette', 'reader', 'focus-address',
]);

export function shortcutFor(input: KeyInput): ShortcutAction | null {
  if (input.type !== 'keyDown') return null;
  const mod = input.control || input.meta;
  const k = input.key.toLowerCase();
  if (mod && !input.shift && k === 't') return 'new-tab';
  if (mod && input.shift && k === 't') return 'reopen-tab';
  if (mod && input.shift && !input.alt && k === 'n') return 'incognito-tab'; // como no Chrome
  if (mod && !input.shift && k === 'w') return 'close-tab';
  if (mod && !input.shift && k === 'l') return 'focus-address';
  if (mod && !input.shift && k === 'k') return 'palette';
  if (mod && !input.shift && k === 'd') return 'bookmark';
  if (mod && input.shift && k === 'b') return 'bookmark-bar';
  if (mod && !input.shift && k === 'h') return 'history';
  if (mod && !input.shift && k === 'f') return 'find';
  if (mod && !input.shift && k === 'p') return 'print';
  if (mod && input.shift && !input.alt && k === 's') return 'capture'; // como no Firefox
  if (mod && input.shift && !input.alt && k === 'u') return 'speech'; // ler em voz alta, como no Edge
  // Ctrl+M silencia a aba, como no Firefox (no Mac, ⌘M continua minimizando a janela).
  if (input.control && !input.meta && !input.shift && !input.alt && k === 'm') return 'mute-tab';
  if (!mod && !input.alt && input.key === 'F11') return 'fullscreen';
  if (!mod && !input.alt && !input.shift && input.key === 'F9') return 'reader'; // como no Firefox
  if ((!mod && !input.alt && input.key === 'F12') || (mod && input.shift && k === 'i')) return 'devtools';
  if (mod && !input.alt && (input.key === '=' || input.key === '+')) return 'zoom-in';
  if (mod && !input.alt && (input.key === '-' || input.key === '_')) return 'zoom-out';
  if (mod && !input.alt && input.key === '0') return 'zoom-reset';
  if ((mod && k === 'g') || (!mod && !input.alt && input.key === 'F3')) return input.shift ? 'find-prev' : 'find-next';
  if (mod && input.shift && k === 'l') return 'autofill'; // como no Bitwarden
  if ((mod && k === 'r') || input.key === 'F5') return 'reload';
  if (mod && input.key === 'Tab') return input.shift ? 'prev-tab' : 'next-tab';
  if (input.shift && !mod && !input.alt && input.key === 'Escape') return 'memory-monitor';
  if (input.alt && input.key === 'ArrowLeft') return 'back';
  if (input.alt && input.key === 'ArrowRight') return 'forward';
  if (mod && /^[1-9]$/.test(input.key)) return `workspace-${Number(input.key)}`;
  return null;
}
