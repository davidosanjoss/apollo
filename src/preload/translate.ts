// Tradução da página no lugar: troca o texto de cada nó de texto (e alguns atributos
// visíveis, como placeholder) pela tradução, sem recriar elementos. Assim botões, links e
// scripts da página continuam funcionando. O original fica guardado para "Mostrar original".
// Roda no preload (isolado da página); quem traduz é o processo principal.

/** Onde não se traduz: código, campos de digitação, estilos, o que o site marcou como não traduzível. */
const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'CODE', 'PRE', 'KBD', 'SAMP', 'VAR', 'TEMPLATE', 'SVG', 'MATH', 'IFRAME', 'OBJECT']);
const ATTRS = ['placeholder', 'title', 'alt', 'aria-label'] as const;
const HAS_LETTER = /\p{L}/u;
/** Por lote ao tradutor: poucos textos por vez mostram o começo da página traduzido logo. */
const BATCH_TEXTS = 60;
const BATCH_CHARS = 5000;

function skipped(el: Element | null): boolean {
  for (let e = el; e; e = e.parentElement) {
    if (SKIP.has(e.tagName.toUpperCase())) return true;
    if (e.getAttribute('translate') === 'no' || e.classList.contains('notranslate') || (e as HTMLElement).isContentEditable) return true;
  }
  return false;
}

const worth = (s: string | null | undefined) => Boolean(s && s.trim().length >= 2 && HAS_LETTER.test(s));

/** Amostra do texto da página (para descobrir o idioma), sem código nem estilos. */
export function sampleText(doc: Document, max = 4000): string {
  const out: string[] = [];
  let n = 0;
  const walker = doc.createTreeWalker(doc.body ?? doc.documentElement, NodeFilter.SHOW_TEXT);
  for (let t = walker.nextNode(); t && n < max; t = walker.nextNode()) {
    const v = t.nodeValue ?? '';
    if (!worth(v) || skipped(t.parentElement)) continue;
    out.push(v.trim());
    n += v.length;
  }
  return out.join(' ').slice(0, max);
}

type Item = { kind: 'text'; node: Text } | { kind: 'attr'; el: Element; attr: string };

export class PageTranslator {
  private readonly texts = new Map<Text, string>();
  private readonly attrs = new Map<Element, Map<string, string>>();
  /** O que o próprio tradutor escreveu (o observador não traduz de novo). */
  private readonly written = new WeakMap<Node, string>();
  private observer: MutationObserver | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private active = false;
  private generation = 0;

  constructor(private readonly doc: Document, private readonly translate: (texts: string[]) => Promise<string[]>) {}

  get isActive(): boolean { return this.active; }

  /** Traduz a página e passa a traduzir o que aparecer depois. Resolve quando a primeira passada termina. */
  async start(): Promise<void> {
    this.active = true;
    const gen = ++this.generation;
    this.observe();
    await this.run(this.collect(this.doc.body ?? this.doc.documentElement), gen);
  }

  /** Volta o texto original de tudo e para de observar. */
  restore(): void {
    this.active = false;
    this.generation++;
    this.observer?.disconnect();
    this.observer = null;
    if (this.timer) clearTimeout(this.timer);
    for (const [node, original] of this.texts) if (node.isConnected) node.nodeValue = original;
    for (const [el, map] of this.attrs) for (const [attr, v] of map) el.setAttribute(attr, v);
    this.texts.clear();
    this.attrs.clear();
  }

  private collect(root: Node): Item[] {
    const items: Item[] = [];
    const walker = this.doc.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    for (let n: Node | null = root; n; n = walker.nextNode()) {
      if (n.nodeType === 3) {
        const t = n as Text;
        if (!this.texts.has(t) && worth(t.nodeValue) && !skipped(t.parentElement)) items.push({ kind: 'text', node: t });
      } else if (n.nodeType === 1) {
        const el = n as Element;
        if (skipped(el)) continue;
        for (const attr of ATTRS) {
          const v = el.getAttribute(attr);
          if (worth(v) && !this.attrs.get(el)?.has(attr)) items.push({ kind: 'attr', el, attr });
        }
      }
    }
    // O que está na tela primeiro (a pessoa vê a tradução onde está olhando).
    const h = this.doc.defaultView?.innerHeight ?? 0;
    const onScreen = (it: Item) => {
      const el = it.kind === 'text' ? it.node.parentElement : it.el;
      const r = el?.getBoundingClientRect?.();
      return Boolean(r && h && r.bottom > 0 && r.top < h);
    };
    return [...items.filter(onScreen), ...items.filter((i) => !onScreen(i))];
  }

  private async run(items: Item[], gen: number): Promise<void> {
    for (let i = 0; i < items.length;) {
      const batch: Item[] = [];
      let chars = 0;
      while (i < items.length && batch.length < BATCH_TEXTS && chars < BATCH_CHARS) {
        const it = items[i++];
        batch.push(it);
        chars += (it.kind === 'text' ? it.node.nodeValue : it.el.getAttribute(it.attr))?.length ?? 0;
      }
      const sources = batch.map((it) => (it.kind === 'text' ? it.node.nodeValue ?? '' : it.el.getAttribute(it.attr) ?? ''));
      const out = await this.translate(sources.map((s) => s.trim()));
      if (gen !== this.generation) return; // "mostrar original" no meio
      batch.forEach((it, k) => this.apply(it, sources[k], out[k]));
    }
  }

  private apply(it: Item, original: string, translated: string | undefined): void {
    if (typeof translated !== 'string' || !translated.trim()) return;
    // Mantém os espaços das pontas (o texto vizinho não gruda).
    const lead = original.match(/^\s*/)![0];
    const trail = original.match(/\s*$/)![0];
    const value = `${lead}${translated.trim()}${trail}`;
    if (it.kind === 'text') {
      if (!it.node.isConnected || it.node.nodeValue !== original) return; // a página mudou o texto nesse meio-tempo
      this.texts.set(it.node, original);
      it.node.nodeValue = value;
      this.written.set(it.node, value);
    } else {
      if (it.el.getAttribute(it.attr) !== original) return;
      const map = this.attrs.get(it.el) ?? new Map<string, string>();
      map.set(it.attr, original);
      this.attrs.set(it.el, map);
      it.el.setAttribute(it.attr, value);
    }
  }

  /** Conteúdo novo (rolagem infinita, menus que abrem): traduz também, em lotes. */
  private observe(): void {
    const pending = new Set<Node>();
    this.observer = new MutationObserver((records) => {
      for (const r of records) {
        if (r.type === 'childList') r.addedNodes.forEach((n) => pending.add(n));
        else if (r.type === 'characterData' && this.written.get(r.target) !== r.target.nodeValue) {
          // A página trocou o texto de um nó já traduzido: o original novo vale.
          this.texts.delete(r.target as Text);
          pending.add(r.target);
        }
      }
      if (!pending.size || this.timer) return;
      this.timer = setTimeout(() => {
        this.timer = null;
        const roots = [...pending].filter((n) => n.isConnected);
        pending.clear();
        const gen = this.generation;
        const items = roots.flatMap((n) => this.collect(n));
        if (items.length) void this.run(items, gen).catch(() => {});
      }, 500);
    });
    this.observer.observe(this.doc.body ?? this.doc.documentElement, { childList: true, subtree: true, characterData: true });
  }
}
