// No Mac, as dicas de atalho mostram os símbolos do sistema: "Ctrl+Shift+T" vira "⌘⇧T".
// (Os atalhos em si já aceitam Cmd ou Ctrl: src/main/shortcuts.ts.)

/** Troca os nomes das teclas pelos símbolos do Mac. Sem "Ctrl+"/"Shift+"/"Alt+", devolve igual. */
export function macKeys(text: string): string {
  return text.replace(/\b(?:Ctrl|Shift|Alt)\+/g, (k) => ({ 'Ctrl+': '⌘', 'Shift+': '⇧', 'Alt+': '⌥' })[k]!);
}

const HAS_KEY = /\b(?:Ctrl|Shift|Alt)\+/;

function fixNode(node: Node): void {
  if (node.nodeType === Node.TEXT_NODE) {
    if (HAS_KEY.test(node.nodeValue ?? '')) node.nodeValue = macKeys(node.nodeValue!);
    return;
  }
  if (!(node instanceof Element)) return;
  for (const attr of ['title', 'placeholder', 'aria-label']) {
    const v = node.getAttribute(attr);
    if (v && HAS_KEY.test(v)) node.setAttribute(attr, macKeys(v));
  }
  for (const child of node.childNodes) fixNode(child);
}

/** Corrige a página agora e tudo o que a interface escrever depois. */
export function useMacKeys(root: HTMLElement): void {
  fixNode(root);
  // A troca é idempotente (o texto novo não tem mais "Ctrl+"): não entra em laço.
  new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'childList') r.addedNodes.forEach(fixNode);
      else fixNode(r.target);
    }
  }).observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['title', 'placeholder', 'aria-label'] });
}
