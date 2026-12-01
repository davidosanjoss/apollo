// Proteção contra impressão digital ("fingerprinting"): sites e rastreadores juntam detalhes
// do computador (como o canvas/WebGL/áudio desenham, a placa de vídeo, os núcleos) para
// reconhecer você sem cookies. Como o Brave, o Apollo não bloqueia essas APIs (quebraria
// sites): devolve valores com um ruído mínimo, invisível, diferente para cada site e a cada
// vez que o Apollo abre, mas estável dentro da visita (o site não percebe nada mudando).
//
// O script roda no mundo da página, antes dos scripts dela (injetado pelo preload). A
// semente vem do processo principal (só ela atravessa; nada da página sai daqui).

export function fingerprintShim(seed: number): string {
  return `(() => {
  const SEED = ${seed >>> 0};
  // Hash inteiro (mistura a semente com uma posição): decide o ruído de cada pixel/amostra.
  const mix = (n) => { let h = (SEED ^ Math.imul(n | 0, 0x9e3779b1)) >>> 0; h = Math.imul(h ^ (h >>> 16), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); return (h ^ (h >>> 16)) >>> 0; };
  const native = (f, name) => { try { Object.defineProperty(f, 'name', { value: name }); } catch {} const s = 'function ' + name + '() { [native code] }'; Object.defineProperty(f, 'toString', { value: () => s }); return f; };
  const wrap = (proto, key, make) => { const d = proto && Object.getOwnPropertyDescriptor(proto, key); if (!d || typeof d.value !== 'function') return; Object.defineProperty(proto, key, { ...d, value: native(make(d.value), key) }); };
  // Canvas grande (editor de imagens, exportar foto) fica de fora: fingerprint usa canvas pequeno.
  const MAX_PIXELS = 500000;

  // Pixels: muda o bit mais baixo de ~1 em cada 30 (imperceptível), sempre os mesmos para a mesma imagem.
  const farblePixels = (data) => { for (let i = 0; i < data.length; i += 4) { const h = mix(i >> 2); if (h % 30 === 0) data[i + (h >> 5) % 3] ^= 1; } };

  const Ctx2D = window.CanvasRenderingContext2D && CanvasRenderingContext2D.prototype;
  const realGetImageData = Ctx2D && Ctx2D.getImageData;
  wrap(Ctx2D, 'getImageData', (orig) => function getImageData(...a) {
    const img = orig.apply(this, a);
    if (img.width * img.height <= MAX_PIXELS) farblePixels(img.data);
    return img;
  });
  // toDataURL / toBlob: lê uma cópia com ruído (a tela de verdade não muda).
  const noisyCopy = (canvas) => {
    const w = canvas.width, h = canvas.height;
    if (!w || !h || w * h > MAX_PIXELS || !realGetImageData) return null;
    try {
      const copy = document.createElement('canvas');
      copy.width = w; copy.height = h;
      const ctx = copy.getContext('2d');
      ctx.drawImage(canvas, 0, 0);
      const img = realGetImageData.call(ctx, 0, 0, w, h);
      farblePixels(img.data);
      ctx.putImageData(img, 0, 0);
      return copy;
    } catch { return null; }
  };
  const CanvasP = window.HTMLCanvasElement && HTMLCanvasElement.prototype;
  wrap(CanvasP, 'toDataURL', (orig) => function toDataURL(...a) { return orig.apply(noisyCopy(this) || this, a); });
  wrap(CanvasP, 'toBlob', (orig) => function toBlob(...a) { return orig.apply(noisyCopy(this) || this, a); });

  // WebGL: placa de vídeo genérica e ruído na leitura dos pixels.
  for (const GL of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
    if (!GL) continue;
    wrap(GL.prototype, 'getParameter', (orig) => function getParameter(p) {
      if (p === 0x9245) return 'Google Inc.'; // UNMASKED_VENDOR_WEBGL
      if (p === 0x9246) return 'ANGLE (Generic GPU)'; // UNMASKED_RENDERER_WEBGL
      return orig.call(this, p);
    });
    wrap(GL.prototype, 'readPixels', (orig) => function readPixels(...a) {
      const r = orig.apply(this, a);
      const out = a[6];
      if (out && out.length && out.length <= MAX_PIXELS * 4 && out.BYTES_PER_ELEMENT === 1) farblePixels(out);
      return r;
    });
  }

  // Áudio: ruído na 7ª casa decimal (inaudível), uma vez por buffer.
  const touched = new WeakSet();
  const farbleAudio = (arr) => { for (let i = 0; i < arr.length; i++) { const h = mix(i); if (h % 8 === 0) arr[i] += ((h >> 3) % 3 - 1) * 1e-7; } };
  wrap(window.AudioBuffer && AudioBuffer.prototype, 'getChannelData', (orig) => function getChannelData(...a) {
    const d = orig.apply(this, a);
    if (!touched.has(d)) { touched.add(d); farbleAudio(d); }
    return d;
  });
  wrap(window.AudioBuffer && AudioBuffer.prototype, 'copyFromChannel', (orig) => function copyFromChannel(dest, ...a) {
    const r = orig.call(this, dest, ...a);
    farbleAudio(dest);
    return r;
  });
  wrap(window.AnalyserNode && AnalyserNode.prototype, 'getFloatFrequencyData', (orig) => function getFloatFrequencyData(arr) {
    const r = orig.call(this, arr);
    farbleAudio(arr);
    return r;
  });

  // Núcleos do processador: um valor entre 2 e o real (pools de workers continuam funcionando).
  try {
    const NavP = Navigator.prototype;
    const d = Object.getOwnPropertyDescriptor(NavP, 'hardwareConcurrency');
    if (d && d.get) {
      const real = d.get.call(navigator) || 4;
      const fake = real <= 2 ? real : 2 + (mix(7) % (real - 1));
      Object.defineProperty(NavP, 'hardwareConcurrency', { ...d, get: native(function () { return fake; }, 'get hardwareConcurrency') });
    }
  } catch {}
})();`;
}
