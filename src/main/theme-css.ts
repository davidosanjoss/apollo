// Tema personalizado nas páginas internas que ficam por cima da página do site (folhas e menus):
// elas têm o próprio CSS, então recebem as variáveis de cor por insertCSS ao carregar e quando o
// tema muda. (A interface principal aplica as mesmas variáveis pelo estado.)
import type { WebContents } from 'electron';

let css = '';
const themed = new Map<WebContents, string | null>();

async function apply(wc: WebContents): Promise<void> {
  if (wc.isDestroyed()) return;
  const old = themed.get(wc);
  if (old) await wc.removeInsertedCSS(old).catch(() => {});
  if (wc.isDestroyed()) return;
  themed.set(wc, css ? await wc.insertCSS(css).catch(() => null) : null);
}

/** Passa a aplicar o tema nesta página (a cada carregamento). */
export function themeWebContents(wc: WebContents): void {
  themed.set(wc, null);
  wc.on('dom-ready', () => { themed.set(wc, null); void apply(wc); });
  wc.once('destroyed', () => themed.delete(wc));
}

/** Tema mudou: troca o CSS em todas as páginas registradas. */
export function setThemeCss(next: string): void {
  if (next === css) return;
  css = next;
  for (const wc of themed.keys()) void apply(wc);
}
