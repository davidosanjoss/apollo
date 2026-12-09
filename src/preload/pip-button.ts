// Controles em cima do próprio vídeo (aparecem ao passar o mouse), como no Opera: velocidade à
// esquerda, "Vídeo flutuante" no meio e volume (até 500%) à direita.
// Ficam num shadow root fechado deste mundo isolado: a página não alcança os botões. Só clique de
// verdade (isTrusted) age; o vídeo flutuante quem abre é o processo principal (mesmo caminho do menu).
import { ipcRenderer } from 'electron';
import { VIDEO_GAINS, VIDEO_RATES, gainLabel, rateLabel } from '../shared/video';
import { boostable, gainOf, mainVideo, setGain } from './video-controls';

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
.bar { position: fixed; z-index: 2147483647; transform: translate(-50%, -4px); opacity: 0; transition: opacity .15s, transform .15s;
  pointer-events: none; font: 600 12px system-ui, sans-serif; }
.bar.show { opacity: 1; transform: translate(-50%, 0); pointer-events: auto; }
button { display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 12px; white-space: nowrap;
  border: 0; border-radius: 15px; background: rgba(255,255,255,.92); color: #1f2023; font: inherit;
  box-shadow: 0 2px 8px rgba(0,0,0,.3); cursor: pointer; }
button:hover, button.open { background: #fff; }
.side { position: absolute; top: 0; padding: 0 10px; font-variant-numeric: tabular-nums; }
.rate { right: calc(100% + 6px); }
.vol { left: calc(100% + 6px); }
.vol.off { color: #8a8f98; }
.menu { position: absolute; top: 36px; display: grid; gap: 4px; padding: 6px; border-radius: 12px; background: rgba(255,255,255,.96);
  box-shadow: 0 4px 16px rgba(0,0,0,.3); }
.menu[hidden] { display: none; }
.menu button { height: 26px; padding: 0 8px; box-shadow: none; background: transparent; justify-content: center; border-radius: 8px; }
.menu button:hover { background: #ececef; }
.menu button.on { background: #1f2023; color: #fff; }
svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.vol svg { stroke-width: 1.4; }`;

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

/** Alto-falante (o mesmo desenho da aba que toca som). */
function speakerIcon(): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of ['M2.5 6h2.5l3.5-3v10l-3.5-3h-2.5z', 'M10.8 5.7a3.2 3.2 0 0 1 0 4.6', 'M12.6 3.9a5.8 5.8 0 0 1 0 8.2']) {
    const p = document.createElementNS(SVG, 'path');
    p.setAttribute('d', d);
    svg.append(p);
  }
  return svg;
}

const button = (className: string, text = '') => Object.assign(document.createElement('button'), { type: 'button', className, textContent: text });

/** Aplica velocidade/volume pedidos pela paleta (Ctrl+K) ao vídeo principal da página. */
function controlFromMain(_e: unknown, cmd: { rate?: number; gain?: number }): void {
  const v = mainVideo(document.querySelectorAll('video'));
  if (!v) return;
  if (typeof cmd.rate === 'number' && (VIDEO_RATES as readonly number[]).includes(cmd.rate)) v.playbackRate = cmd.rate;
  if (typeof cmd.gain === 'number' && (VIDEO_GAINS as readonly number[]).includes(cmd.gain)) setGain(v, cmd.gain);
}

export function installPipButton(): void {
  if (window !== window.top) return;
  ipcRenderer.on('apollo:video-control', controlFromMain);
  let bar: HTMLDivElement | null = null;
  let parts: { pip: HTMLButtonElement; rate: HTMLButtonElement; vol: HTMLButtonElement; menu: HTMLDivElement } | null = null;
  let current: HTMLVideoElement | null = null;
  let menuFor: 'rate' | 'vol' | null = null;
  let hideTimer = 0;
  let raf = 0;

  const refresh = () => {
    if (!parts || !current) return;
    parts.rate.textContent = rateLabel(current.playbackRate);
    parts.rate.title = 'Velocidade do vídeo';
    const boost = boostable(current);
    parts.vol.replaceChildren(speakerIcon(), Object.assign(document.createElement('span'), { textContent: gainLabel(gainOf(current)) }));
    parts.vol.classList.toggle('off', !boost);
    parts.vol.title = boost ? 'Volume do vídeo (até 500%)' : 'Este vídeo não permite aumentar o volume (vem de outro site)';
  };
  const closeMenu = () => {
    menuFor = null;
    if (!parts) return;
    parts.menu.hidden = true;
    parts.rate.classList.remove('open');
    parts.vol.classList.remove('open');
  };
  const openMenu = (kind: 'rate' | 'vol') => {
    if (!parts || !current) return;
    if (menuFor === kind) return closeMenu();
    closeMenu();
    if (kind === 'vol' && !boostable(current)) return;
    menuFor = kind;
    const anchor = kind === 'rate' ? parts.rate : parts.vol;
    anchor.classList.add('open');
    const values: readonly number[] = kind === 'rate' ? VIDEO_RATES : VIDEO_GAINS;
    const now = kind === 'rate' ? current.playbackRate : gainOf(current);
    parts.menu.style.gridTemplateColumns = `repeat(${kind === 'rate' ? 3 : values.length}, auto)`;
    parts.menu.replaceChildren(...values.map((x) => {
      const b = button(x === now ? 'on' : '', kind === 'rate' ? rateLabel(x) : gainLabel(x));
      b.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!e.isTrusted || !current) return;
        if (kind === 'rate') current.playbackRate = x;
        else setGain(current, x);
        closeMenu();
        refresh();
      }, true);
      return b;
    }));
    parts.menu.hidden = false;
    // Abaixo do botão que abriu (a lista da velocidade alinha pela direita, a do volume pela esquerda).
    const left = kind === 'rate' ? anchor.offsetLeft + anchor.offsetWidth - parts.menu.offsetWidth : anchor.offsetLeft;
    parts.menu.style.left = `${left}px`;
  };

  const ensure = () => {
    if (bar?.isConnected) return bar;
    const host = document.createElement('apollo-pip');
    const root = host.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = CSS;
    bar = document.createElement('div');
    bar.className = 'bar';
    // Montado nó a nó: sites com Trusted Types (YouTube) recusam innerHTML com texto comum.
    const pip = button('pip');
    pip.append(pipIcon(), Object.assign(document.createElement('span'), { textContent: 'Vídeo flutuante' }));
    const rate = button('side rate');
    const vol = button('side vol');
    const menu = document.createElement('div');
    menu.className = 'menu';
    menu.hidden = true;
    parts = { pip, rate, vol, menu };
    const onClick = (el: HTMLElement, fn: () => void) => el.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.isTrusted) fn();
    }, true);
    onClick(pip, () => { hide(); ipcRenderer.send('apollo:pip-button'); });
    onClick(rate, () => openMenu('rate'));
    onClick(vol, () => openMenu('vol'));
    // A página não recebe os cliques nos controles (ex.: o YouTube pausaria o vídeo).
    for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'dblclick']) bar.addEventListener(t, (e) => e.stopPropagation());
    bar.addEventListener('pointerenter', () => clearTimeout(hideTimer));
    bar.append(rate, pip, vol, menu);
    root.append(style, bar);
    document.documentElement.append(host);
    return bar;
  };
  const hide = () => { closeMenu(); bar?.classList.remove('show'); };
  const update = (x: number, y: number, overBar: boolean) => {
    if (menuFor || overBar) { clearTimeout(hideTimer); return; }
    const hit = videoAt(document.querySelectorAll('video'), x, y);
    if (!hit || document.pictureInPictureElement === hit.video || document.fullscreenElement) {
      clearTimeout(hideTimer);
      hideTimer = window.setTimeout(hide, 600);
      return;
    }
    clearTimeout(hideTimer);
    const b = ensure();
    current = hit.video;
    refresh();
    b.style.left = `${Math.round(hit.rect.left + hit.rect.width / 2)}px`;
    b.style.top = `${Math.round(Math.max(hit.rect.top, 0) + 12)}px`;
    b.classList.add('show');
    hideTimer = window.setTimeout(hide, 2500); // parado em cima do vídeo: some sozinho
  };
  window.addEventListener('pointermove', (e) => {
    if (!e.isTrusted || e.pointerType === 'touch') return;
    const overBar = e.target instanceof Element && e.target.localName === 'apollo-pip';
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => update(e.clientX, e.clientY, overBar));
  }, { passive: true, capture: true });
  // Clique fora fecha a lista aberta.
  window.addEventListener('pointerdown', (e) => {
    if (menuFor && !(e.target instanceof Element && e.target.localName === 'apollo-pip')) { closeMenu(); hideTimer = window.setTimeout(hide, 600); }
  }, true);
  window.addEventListener('keydown', (e) => { if (menuFor && e.key === 'Escape') closeMenu(); }, true);
  window.addEventListener('scroll', () => { if (!menuFor) hide(); }, { passive: true, capture: true });
  document.addEventListener('mouseleave', () => { if (menuFor) return; clearTimeout(hideTimer); hideTimer = window.setTimeout(hide, 300); });
}
