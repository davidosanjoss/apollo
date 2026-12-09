// Velocidade e reforço de volume do vídeo (como no Firefox e no Opera). Roda no mundo isolado da
// aba: a página não vê o grafo de áudio nem os controles.

/**
 * O som deste vídeo pode passar pelo Web Audio? Vídeo de outro site sem CORS sairia mudo (o
 * navegador zera o áudio de mídia de outra origem), então o reforço só vale para blob/data (MSE,
 * como o YouTube), stream (srcObject: chamada, câmera), mesma origem ou mídia pedida com CORS.
 */
export function canBoost(src: string, pageUrl: string, crossOrigin: string | null, stream = false): boolean {
  if (stream) return true;
  if (!src) return false;
  if (src.startsWith('blob:') || src.startsWith('data:')) return true;
  try {
    return new URL(src, pageUrl).origin === new URL(pageUrl).origin || crossOrigin !== null;
  } catch {
    return false;
  }
}

/** O vídeo que os comandos da paleta controlam: o que está tocando, senão o maior. */
export function mainVideo<V extends { paused: boolean; getBoundingClientRect(): { width: number; height: number } }>(videos: Iterable<V>): V | null {
  let best: V | null = null;
  let score = -1;
  for (const v of videos) {
    const r = v.getBoundingClientRect();
    const s = r.width * r.height + (v.paused ? 0 : 1e9);
    if (s > score) { best = v; score = s; }
  }
  return best;
}

interface Graph { ctx: AudioContext; gain: GainNode; comp: DynamicsCompressorNode }
const graphs = new WeakMap<HTMLMediaElement, Graph>();

/** canBoost para um elemento de vídeo de verdade. */
export function boostable(v: HTMLMediaElement): boolean {
  return canBoost(v.currentSrc, location.href, v.crossOrigin, v.srcObject !== null);
}

export function gainOf(v: HTMLMediaElement): number {
  return graphs.get(v)?.gain.gain.value ?? 1;
}

/** Ajusta o volume do vídeo (1 = normal). Devolve false se este vídeo não permite reforço. */
export function setGain(v: HTMLMediaElement, g: number): boolean {
  let graph = graphs.get(v);
  if (!graph) {
    if (g === 1) return true;
    if (!boostable(v)) return false;
    const ctx = new AudioContext();
    // Uma vez ligado ao Web Audio, o som do vídeo só sai pelo grafo (fica ligado, com ganho 1).
    const source = ctx.createMediaElementSource(v);
    const gain = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -6;
    comp.knee.value = 6;
    comp.ratio.value = 12;
    source.connect(gain);
    graph = { ctx, gain, comp };
    graphs.set(v, graph);
  }
  graph.gain.gain.value = g;
  graph.gain.disconnect();
  graph.comp.disconnect();
  if (g > 1) graph.gain.connect(graph.comp).connect(graph.ctx.destination);
  else graph.gain.connect(graph.ctx.destination);
  void graph.ctx.resume();
  return true;
}
