// Capturar página: área visível, página inteira (pelo protocolo do DevTools) ou um
// recorte escolhido na janela de pré-visualização. A imagem fica no processo principal;
// a UI recebe uma cópia só para mostrar.
import { nativeImage, type NativeImage, type WebContents } from 'electron';

export type CaptureMode = 'visible' | 'full';

/** Altura máxima da página inteira (páginas infinitas: corta aqui). */
export const FULL_PAGE_MAX_HEIGHT = 16_000;

export interface Rect { x: number; y: number; width: number; height: number }

export function captureVisible(wc: WebContents): Promise<NativeImage> {
  return wc.capturePage();
}

/** Página inteira: rola virtualmente pelo Chromium, sem mexer na página. */
export async function captureFullPage(wc: WebContents): Promise<{ image: NativeImage; cut: boolean }> {
  const dbg = wc.debugger;
  const attachHere = !dbg.isAttached();
  if (attachHere) dbg.attach('1.3');
  try {
    const m = await dbg.sendCommand('Page.getLayoutMetrics') as { cssContentSize?: { width: number; height: number }; contentSize: { width: number; height: number } };
    const size = m.cssContentSize ?? m.contentSize;
    const width = Math.max(1, Math.ceil(size.width));
    const height = Math.max(1, Math.min(Math.ceil(size.height), FULL_PAGE_MAX_HEIGHT));
    const r = await dbg.sendCommand('Page.captureScreenshot', {
      format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: 1 },
    }) as { data: string };
    return { image: nativeImage.createFromBuffer(Buffer.from(r.data, 'base64')), cut: size.height > FULL_PAGE_MAX_HEIGHT };
  } finally {
    if (attachHere && dbg.isAttached()) dbg.detach();
  }
}

/** Recorte válido dentro da imagem (inteiros, pelo menos 1×1), ou null. */
export function clampRect(r: Rect, size: { width: number; height: number }): Rect | null {
  const x = Math.max(0, Math.min(Math.round(r.x), size.width - 1));
  const y = Math.max(0, Math.min(Math.round(r.y), size.height - 1));
  const width = Math.min(Math.round(r.width), size.width - x);
  const height = Math.min(Math.round(r.height), size.height - y);
  return width >= 1 && height >= 1 ? { x, y, width, height } : null;
}

/** Tamanho para mandar à IA: o lado maior até `maxSide` (limite dos provedores), sem aumentar. */
export function fitSize(width: number, height: number, maxSide = 7_900): { width: number; height: number } {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Imagem pronta para a IA: PNG se couber em ~4,5 MB; senão JPEG, diminuindo até caber. */
export function imageForAi(img: NativeImage): { mime: 'image/png' | 'image/jpeg'; base64: string } {
  const LIMIT = 4_500_000; // em base64 (os provedores aceitam ~5 MB por imagem)
  let current = img;
  const { width, height } = img.getSize();
  const fit = fitSize(width, height);
  if (fit.width !== width) current = img.resize({ width: fit.width, height: fit.height, quality: 'best' });
  const png = current.toPNG().toString('base64');
  if (png.length <= LIMIT) return { mime: 'image/png', base64: png };
  for (let i = 0; i < 8; i++) {
    const jpg = current.toJPEG(85).toString('base64');
    if (jpg.length <= LIMIT) return { mime: 'image/jpeg', base64: jpg };
    const s = current.getSize();
    current = current.resize({ width: Math.round(s.width * 0.75), height: Math.round(s.height * 0.75), quality: 'best' });
  }
  return { mime: 'image/jpeg', base64: current.toJPEG(70).toString('base64') };
}

/** Miniatura (para o anexo no painel). */
export function thumbnail(img: NativeImage, width = 160): string {
  const s = img.getSize();
  const w = Math.min(width, s.width);
  return img.resize({ width: w, quality: 'good' }).toDataURL();
}

/** Nome do arquivo: "Captura 2026-12-02 14.05.33.png". */
export function captureFileName(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `Captura ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}.${p(d.getSeconds())}.png`;
}
