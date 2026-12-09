// Esconder um elemento com um clique (como o Distraction Control do Safari e o seletor do
// uBlock): o usuário aponta o que incomoda e o Apollo guarda uma regra de CSS para o site.
// A sobreposição fica num shadow root fechado deste mundo isolado; a página não vê nem recebe
// os cliques enquanto o seletor está ligado.
import { ipcRenderer } from 'electron';

/** Escapa um identificador para CSS (CSS.escape nem sempre existe fora do navegador). */
export function cssEscape(s: string): string {
  return [...s].map((c, i) => {
    // Dígito no começo (ou logo depois de um "-" inicial) vira código: "1a" → "\31 a".
    if (/\d/.test(c) && (i === 0 || (i === 1 && s[0] === '-'))) return `\\3${c} `;
    return /[\w-]/.test(c) || c.charCodeAt(0) >= 0xa0 ? c : `\\${c}`;
  }).join('');
}

/** Ids e classes geradas (hash de build, contador) mudam a cada carga: não servem de regra. */
const generated = (s: string) => /\d{3,}/.test(s) || /^[a-z]{1,3}-[a-zA-Z0-9]{5,}$/.test(s) || /[A-Z].*[0-9]|[0-9].*[A-Z]/.test(s) && s.length > 6 || s.length > 40;

/**
 * Seletor que acha só este elemento: sobe pelos ancestrais (id estável encerra), com classes
 * estáveis e, quando há irmãos iguais, a posição (:nth-of-type).
 */
export function selectorFor(target: Element): string {
  const doc = target.ownerDocument;
  const parts: string[] = [];
  let node: Element | null = target;
  while (node && node.localName !== 'html' && node.localName !== 'body') {
    if (node.id && !generated(node.id)) {
      parts.unshift(`#${cssEscape(node.id)}`);
      if (doc.querySelectorAll(parts.join(' > ')).length === 1) return parts.join(' > ');
      parts.shift();
    }
    let part = node.localName;
    const classes = [...node.classList].filter((c) => !generated(c)).slice(0, 3);
    part += classes.map((c) => `.${cssEscape(c)}`).join('');
    const parent: Element | null = node.parentElement;
    if (parent) {
      const sameTag = [...parent.children].filter((c) => c.localName === node!.localName);
      if (sameTag.length > 1 && [...parent.children].filter((c) => c.matches(part)).length > 1) {
        part += `:nth-of-type(${sameTag.indexOf(node) + 1})`;
      }
    }
    parts.unshift(part);
    const sel = parts.join(' > ');
    if (doc.querySelectorAll(sel).length === 1) return sel;
    node = parent;
  }
  return parts.join(' > ');
}

const CSS = `
:host { all: initial; }
.box { position: fixed; z-index: 2147483646; pointer-events: none; background: rgba(229, 83, 75, .18); outline: 2px solid #e5534b;
  border-radius: 3px; transition: all .06s; }
.tag { position: fixed; z-index: 2147483647; pointer-events: none; padding: 2px 6px; border-radius: 4px; background: #e5534b; color: #fff;
  font: 600 11px system-ui, sans-serif; white-space: nowrap; }
.bar { position: fixed; z-index: 2147483647; left: 50%; bottom: 16px; transform: translateX(-50%); padding: 8px 14px; border-radius: 12px;
  background: rgba(31, 32, 35, .94); color: #fff; font: 500 13px system-ui, sans-serif; box-shadow: 0 4px 16px rgba(0,0,0,.3); pointer-events: none; }
kbd { font: inherit; padding: 0 5px; border-radius: 4px; background: rgba(255,255,255,.18); }`;

let active: (() => void) | null = null;

/** Liga o seletor. (x, y): já começa no elemento sob o clique do botão direito. */
export function startPicker(x?: number, y?: number): void {
  active?.();
  const host = document.createElement('apollo-picker');
  const root = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = CSS;
  const box = Object.assign(document.createElement('div'), { className: 'box' });
  const tag = Object.assign(document.createElement('div'), { className: 'tag' });
  const bar = Object.assign(document.createElement('div'), { className: 'bar' });
  // Montado nó a nó (Trusted Types).
  const kbd = (t: string) => Object.assign(document.createElement('kbd'), { textContent: t });
  bar.append('Clique no que quer esconder · ', kbd('↑'), ' pega o bloco maior · ', kbd('Esc'), ' cancela');
  root.append(style, box, tag, bar);
  document.documentElement.append(host);

  let target: Element | null = null;
  const trail: Element[] = []; // ↑ sobe; ↓ volta
  const show = () => {
    if (!target) { box.hidden = tag.hidden = true; return; }
    const r = target.getBoundingClientRect();
    box.hidden = tag.hidden = false;
    Object.assign(box.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    tag.textContent = `${target.localName}${target.id ? `#${target.id}` : ''} · ${Math.round(r.width)}×${Math.round(r.height)}`;
    Object.assign(tag.style, { left: `${Math.max(r.left, 4)}px`, top: `${r.top > 24 ? r.top - 22 : r.bottom + 4}px` });
  };
  const at = (px: number, py: number) => {
    const el = document.elementFromPoint(px, py);
    target = el && el !== host && el.localName !== 'html' && el.localName !== 'body' ? el : null;
    trail.length = 0;
    show();
  };
  const block = (e: Event) => { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); };
  const onMove = (e: MouseEvent) => { if (e.isTrusted) at(e.clientX, e.clientY); };
  const onClick = (e: MouseEvent) => {
    block(e);
    if (!e.isTrusted || e.button !== 0 || !target) return;
    const selector = selectorFor(target);
    stop();
    ipcRenderer.send('apollo:element-picked', selector);
  };
  const onKey = (e: KeyboardEvent) => {
    if (!e.isTrusted) return;
    if (e.key === 'Escape') { block(e); stop(); return; }
    if (e.key === 'ArrowUp' && target?.parentElement && target.parentElement.localName !== 'body') {
      block(e); trail.push(target); target = target.parentElement; show();
    } else if (e.key === 'ArrowDown' && trail.length) {
      block(e); target = trail.pop()!; show();
    }
  };
  const swallow = ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'auxclick', 'dblclick', 'contextmenu'];
  const stop = () => {
    window.removeEventListener('mousemove', onMove, true);
    window.removeEventListener('click', onClick, true);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('scroll', show, true);
    for (const t of swallow) window.removeEventListener(t, block, true);
    host.remove();
    active = null;
  };
  window.addEventListener('mousemove', onMove, true);
  window.addEventListener('click', onClick, true);
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('scroll', show, true);
  for (const t of swallow) window.addEventListener(t, block, true);
  active = stop;
  if (x !== undefined && y !== undefined) at(x, y); else show();
}

export function installElementPicker(): void {
  if (window !== window.top) return;
  ipcRenderer.on('apollo:pick-element', (_e, p: { x?: number; y?: number } | null) => startPicker(p?.x, p?.y));
}
