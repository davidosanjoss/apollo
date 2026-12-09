// Vídeo flutuante como no Opera: um botão em cima do próprio vídeo (aparece ao passar o mouse).
// Fica num shadow root fechado deste mundo isolado: a página não alcança o botão. Só clique de
// verdade (isTrusted) pede o vídeo flutuante; quem abre é o processo principal (mesmo caminho do menu).
import { ipcRenderer } from 'electron';

/** Vídeos menores que isso (miniaturas, anúncios) não ganham o botão. */
export const PIP_MIN_WIDTH = 240;
export const PIP_MIN_HEIGHT = 135;

/** O vídeo sob o ponto (x, y), se grande o bastante e com imagem. */
export function videoAt<V extends { getBoundingClientRect(): DOMRect; readyState: number }>(videos: Iterable<V>, x: number, y: number): { video: V; rect: DOMRect } | null {
  for (const v of videos) {
    const r = v.getBoundingClientRect();
    if (r.width < PIP_MIN_WIDTH || r.height < PIP_MIN_HEIGHT || v.readyState < 1) continue;
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return { video: v, rect: r };
  }
  return null;
}

const CSS = `
:host { all: initial; }
button { position: fixed; z-index: 2147483647; display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 12px;
  border: 0; border-radius: 15px; background: rgba(255,255,255,.92); color: #1f2023; font: 600 12px system-ui, sans-serif;
  box-shadow: 0 2px 8px rgba(0,0,0,.3); cursor: pointer; opacity: 0; transform: translate(-50%, -4px); transition: opacity .15s, transform .15s;
  pointer-events: none; }
button.show { opacity: 1; transform: translate(-50%, 0); pointer-events: auto; }
button:hover { background: #fff; }
svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 1.8; }`;

const SVG = 'http://www.w3.org/2000/svg';
/** Ícone do botão (tela com uma janelinha no canto). */
function pipIcon(): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  for (const [x, y, w, h, rx] of [[3, 5, 18, 14, 2], [12, 11, 7, 6, 1]]) {
    const r = document.createElementNS(SVG, 'rect');
    for (const [k, v] of Object.entries({ x, y, width: w, height: h, rx })) r.setAttribute(k, String(v));
    svg.append(r);
  }
  return svg;
}

export function installPipButton(): void {
  if (window !== window.top) return;
  let btn: HTMLButtonElement | null = null;
  let hideTimer = 0;
  let raf = 0;
  const ensure = () => {
    if (btn?.isConnected) return btn;
    const host = document.createElement('apollo-pip');
    const root = host.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = CSS;
    btn = document.createElement('button');
    btn.type = 'button';
    // Montado nó a nó: sites com Trusted Types (YouTube) recusam innerHTML com texto comum.
    btn.append(pipIcon(), Object.assign(document.createElement('span'), { textContent: 'Vídeo flutuante' }));
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!e.isTrusted) return;
      btn?.classList.remove('show');
      ipcRenderer.send('apollo:pip-button');
    }, true);
    btn.addEventListener('pointerenter', () => clearTimeout(hideTimer));
    root.append(style, btn);
    document.documentElement.append(host);
    return btn;
  };
  const hide = () => btn?.classList.remove('show');
  const update = (x: number, y: number) => {
    const hit = videoAt(document.querySelectorAll('video'), x, y);
    if (!hit || document.pictureInPictureElement === hit.video || document.fullscreenElement) {
      clearTimeout(hideTimer);
      hideTimer = window.setTimeout(hide, 600);
      return;
    }
    clearTimeout(hideTimer);
    const b = ensure();
    b.style.left = `${Math.round(hit.rect.left + hit.rect.width / 2)}px`;
    b.style.top = `${Math.round(Math.max(hit.rect.top, 0) + 12)}px`;
    b.classList.add('show');
    hideTimer = window.setTimeout(hide, 2500); // parado em cima do vídeo: some sozinho
  };
  window.addEventListener('pointermove', (e) => {
    if (!e.isTrusted || e.pointerType === 'touch') return;
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => update(e.clientX, e.clientY));
  }, { passive: true, capture: true });
  window.addEventListener('scroll', hide, { passive: true, capture: true });
  document.addEventListener('mouseleave', () => { clearTimeout(hideTimer); hideTimer = window.setTimeout(hide, 300); });
}
