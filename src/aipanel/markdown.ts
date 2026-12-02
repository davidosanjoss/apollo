// Markdown simples → DOM, sem innerHTML: o texto vem de um modelo de IA (que pode repetir
// conteúdo de páginas), então nada vira HTML ativo. Links só http(s), tratados por quem chama.

type Inline = (Node | string)[];

const SAFE_URL = /^https?:\/\/[^\s]+$/i;

export function renderInline(text: string, doc: Document = document): Inline {
  const out: Inline = [];
  // Ordem importa: código primeiro (nada é interpretado dentro dele).
  const re = /`([^`\n]+)`|\*\*([^*\n]+)\*\*|__([^_\n]+)__|\[([^\]\n]+)\]\(([^)\s]+)\)|(?<![\w*])\*([^*\n]+)\*(?!\w)|(?<!\w)_([^_\n]+)_(?!\w)/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[1] !== undefined) { const c = doc.createElement('code'); c.textContent = m[1]; out.push(c); }
    else if (m[2] !== undefined || m[3] !== undefined) { const b = doc.createElement('strong'); b.append(...renderInline(m[2] ?? m[3], doc)); out.push(b); }
    else if (m[4] !== undefined) {
      if (SAFE_URL.test(m[5])) {
        const a = doc.createElement('a');
        a.href = m[5];
        a.title = m[5];
        a.append(...renderInline(m[4], doc));
        out.push(a);
      } else out.push(m[4]);
    } else { const i = doc.createElement('em'); i.append(...renderInline(m[6] ?? m[7], doc)); out.push(i); }
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** Converte o texto em blocos (parágrafos, títulos, listas, citações e código). */
export function renderMarkdown(src: string, doc: Document = document): DocumentFragment {
  const frag = doc.createDocumentFragment();
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  let i = 0;
  const para: string[] = [];
  const flush = () => {
    if (!para.length) return;
    const p = doc.createElement('p');
    para.forEach((l, k) => { if (k) p.append(doc.createElement('br')); p.append(...renderInline(l, doc)); });
    frag.append(p);
    para.length = 0;
  };
  while (i < lines.length) {
    const line = lines[i];
    const fence = /^\s*(```|~~~)\s*([\w+-]*)\s*$/.exec(line);
    if (fence) {
      flush();
      const body: string[] = [];
      i++;
      while (i < lines.length && !new RegExp(`^\\s*${fence[1]}\\s*$`).test(lines[i])) body.push(lines[i++]);
      i++; // fecha (ou fim do texto, se ainda chegando)
      const pre = doc.createElement('pre');
      const code = doc.createElement('code');
      if (fence[2]) code.dataset.lang = fence[2];
      code.textContent = body.join('\n');
      pre.append(code);
      frag.append(pre);
      continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      flush();
      const el = doc.createElement(`h${Math.min(h[1].length + 1, 4)}`); // h2..h4: o painel é pequeno
      el.append(...renderInline(h[2], doc));
      frag.append(el);
      i++;
      continue;
    }
    const li = /^\s*([-*+]|\d+[.)])\s+(.*)$/.exec(line);
    if (li) {
      flush();
      const ordered = /\d/.test(li[1]);
      const list = doc.createElement(ordered ? 'ol' : 'ul');
      if (ordered && parseInt(li[1], 10) !== 1) list.setAttribute('start', String(parseInt(li[1], 10)));
      while (i < lines.length) {
        const m = /^\s*([-*+]|\d+[.)])\s+(.*)$/.exec(lines[i]);
        if (!m || /\d/.test(m[1]) !== ordered) break;
        const item = doc.createElement('li');
        item.append(...renderInline(m[2], doc));
        // Linhas de continuação (recuadas) ficam no mesmo item.
        while (i + 1 < lines.length && /^\s{2,}\S/.test(lines[i + 1]) && !/^\s*([-*+]|\d+[.)])\s+/.test(lines[i + 1])) {
          item.append(' ', ...renderInline(lines[++i].trim(), doc));
        }
        list.append(item);
        i++;
      }
      frag.append(list);
      continue;
    }
    if (/^\s*>/.test(line)) {
      flush();
      const quote: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) quote.push(lines[i++].replace(/^\s*>\s?/, ''));
      const bq = doc.createElement('blockquote');
      bq.append(renderMarkdown(quote.join('\n'), doc));
      frag.append(bq);
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { flush(); frag.append(doc.createElement('hr')); i++; continue; }
    if (!line.trim()) { flush(); i++; continue; }
    para.push(line);
    i++;
  }
  flush();
  return frag;
}
