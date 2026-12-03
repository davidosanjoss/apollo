// Gestos do mouse: segure o botão direito, desenhe e solte. Puro (sem Electron), para testar.
// O main alimenta com os eventos de `before-mouse-event` da aba — vêm do sistema, a página
// não consegue imitar um gesto.
import type { ShortcutAction } from './shortcuts';

export type Stroke = 'U' | 'D' | 'L' | 'R';

/** Gestos e o que fazem (ordem = como aparecem nas configurações). */
export const GESTURES: { strokes: string; action: ShortcutAction; label: string }[] = [
  { strokes: 'L', action: 'back', label: 'Voltar' },
  { strokes: 'R', action: 'forward', label: 'Avançar' },
  { strokes: 'UD', action: 'reload', label: 'Recarregar' },
  { strokes: 'D', action: 'new-tab', label: 'Nova aba' },
  { strokes: 'DR', action: 'close-tab', label: 'Fechar a aba' },
  { strokes: 'U', action: 'reopen-tab', label: 'Reabrir a última aba fechada' },
  { strokes: 'UR', action: 'next-tab', label: 'Próxima aba' },
  { strokes: 'UL', action: 'prev-tab', label: 'Aba anterior' },
];

export const STROKE_ARROWS: Record<Stroke, string> = { U: '↑', D: '↓', L: '←', R: '→' };

/** Quanto o mouse anda (px) até virar gesto; menos que isso é um clique direito comum. */
export const START_PX = 14;
/** Tamanho mínimo de cada traço. */
export const STROKE_PX = 28;
/** Traços demais: rabisco, não gesto. */
const MAX_STROKES = 4;

export function gestureAction(strokes: string): ShortcutAction | null {
  return GESTURES.find((g) => g.strokes === strokes)?.action ?? null;
}

export interface MouseLike {
  type: string;
  button?: 'left' | 'middle' | 'right';
  x: number;
  y: number;
  modifiers?: string[];
}

export type GestureResult =
  /** Evento comum: segue para a página. */
  | { kind: 'pass' }
  /** Parte de um gesto: a página não recebe. */
  | { kind: 'consume' }
  /** Botão solto depois de um gesto (action null: gesto desconhecido, só cancela o menu). */
  | { kind: 'done'; strokes: string; action: ShortcutAction | null }
  /** Botão solto sem gesto: é um clique direito (mostra o menu, se estava esperando). */
  | { kind: 'click' };

/** Um por aba. Também diz ao menu de contexto se deve esperar (botão ainda apertado). */
export class GestureTracker {
  private down: { x: number; y: number } | null = null;
  private anchor = { x: 0, y: 0 };
  private active = false;
  private strokes: Stroke[] = [];
  private lastGestureAt = 0;

  constructor(private readonly now: () => number = Date.now) {}

  /** O botão direito está apertado (o menu de contexto espera ele ser solto). */
  get pressing(): boolean { return this.down !== null; }

  /** Um gesto acabou agora há pouco (o menu que chega depois do mouseUp, no Windows, é ignorado). */
  justGestured(): boolean { return this.now() - this.lastGestureAt < 400; }

  feed(e: MouseLike): GestureResult {
    if (e.type === 'mouseDown' && e.button === 'right') {
      this.reset();
      this.down = { x: e.x, y: e.y };
      this.anchor = { x: e.x, y: e.y };
      return { kind: 'pass' };
    }
    if (!this.down) return { kind: 'pass' };

    if (e.type === 'mouseMove') {
      // Soltou fora da página (o mouseUp não veio): o movimento sem o botão encerra.
      if (e.modifiers && !e.modifiers.includes('rightbuttondown')) { this.reset(); return { kind: 'pass' }; }
      if (!this.active && Math.hypot(e.x - this.down.x, e.y - this.down.y) >= START_PX) this.active = true;
      if (this.active) this.track(e.x, e.y);
      return this.active ? { kind: 'consume' } : { kind: 'pass' };
    }
    if (e.type === 'mouseUp' && e.button === 'right') {
      const wasActive = this.active;
      const strokes = this.strokes.join('');
      this.reset();
      if (!wasActive) return { kind: 'click' };
      this.lastGestureAt = this.now();
      return { kind: 'done', strokes, action: strokes.length <= MAX_STROKES ? gestureAction(strokes) : null };
    }
    if (e.type === 'mouseDown') {
      // Outro botão no meio do gesto: desiste (e o clique não vai para a página).
      const was = this.active;
      this.reset();
      return was ? { kind: 'consume' } : { kind: 'pass' };
    }
    return this.active ? { kind: 'consume' } : { kind: 'pass' };
  }

  /** Direção dominante de cada trecho; troca de direção vira um traço novo. */
  private track(x: number, y: number): void {
    const dx = x - this.anchor.x, dy = y - this.anchor.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < STROKE_PX) return;
    const dir: Stroke = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'R' : 'L') : (dy > 0 ? 'D' : 'U');
    if (this.strokes.at(-1) !== dir) this.strokes.push(dir);
    this.anchor = { x, y };
  }

  private reset(): void {
    this.down = null;
    this.active = false;
    this.strokes = [];
  }
}
