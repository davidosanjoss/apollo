// Camadas flutuantes (janelas da chave/escudo/permissões, monitor, menus, sugestões do endereço) e a
// área de arrastar a janela.
//
// Sem moldura do sistema, a barra de cima e a faixa das abas são "arrastar a janela" (app-region:
// drag, na interface). Essa área vale para a janela inteira, mesmo onde uma view nativa está por
// cima: a parte de um botão da janela de Proteção sobre a barra virava arrastar e não recebia o
// clique. Aqui cada camada flutuante avisa quando aparece, some ou muda de lugar, e a interface abre
// um "buraco" (no-drag) exatamente sobre ela.
import type { WebContentsView } from 'electron';

export interface Rect { x: number; y: number; width: number; height: number }

const views = new Set<WebContentsView>();
let listener: ((rects: Rect[]) => void) | null = null;
let queued = false;

/** Onde estão as camadas flutuantes à mostra. */
export function floatingRects(): Rect[] {
  const out: Rect[] = [];
  for (const v of views) {
    if (v.webContents.isDestroyed()) { views.delete(v); continue; }
    if (v.getVisible()) out.push(v.getBounds());
  }
  return out;
}

function changed(): void {
  if (queued || !listener) return;
  queued = true;
  queueMicrotask(() => { queued = false; listener?.(floatingRects()); });
}

/** Acompanha uma camada flutuante: cada setBounds/setVisible dela avisa (agrupado por microtarefa). */
export function trackFloatingView(view: WebContentsView): void {
  if (views.has(view)) return;
  views.add(view);
  const setBounds = view.setBounds.bind(view);
  const setVisible = view.setVisible.bind(view);
  view.setBounds = (b) => { setBounds(b); changed(); };
  view.setVisible = (v) => { setVisible(v); changed(); };
  view.webContents.once('destroyed', () => { views.delete(view); changed(); });
}

/** Quem recebe as mudanças (a janela, que repassa à interface). */
export function onFloatingRects(fn: ((rects: Rect[]) => void) | null): void {
  listener = fn;
  changed();
}
