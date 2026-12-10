// Versões e notas de versão (puro). As notas vêm do CHANGELOG (markdown simples) e
// viram blocos de texto: a interface desenha com textContent, nunca como HTML.

/** -1, 0 ou 1. Aceita "v0.7.0", "0.7.0", "0.7.0-beta.1" (pré-versão < versão final). */
export function compareVersions(a: string, b: string): number {
  const parse = (v: string) => {
    const [main, pre] = v.trim().replace(/^v/i, '').split('-', 2);
    return { nums: main.split('.').map((n) => Number.parseInt(n, 10) || 0), pre: pre ?? null };
  };
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < Math.max(x.nums.length, y.nums.length); i++) {
    const d = (x.nums[i] ?? 0) - (y.nums[i] ?? 0);
    if (d) return d > 0 ? 1 : -1;
  }
  if (x.pre === y.pre) return 0;
  if (x.pre === null) return 1;
  if (y.pre === null) return -1;
  return x.pre > y.pre ? 1 : -1;
}

/** Texto com marcação (negrito, itálico, código, link). Links só http(s). */
export type Inline =
  | { t: 'text' | 'code'; text: string }
  | { t: 'strong' | 'em'; children: Inline[] }
  | { t: 'link'; url: string; children: Inline[] };

export type Align = 'left' | 'right' | 'center' | null;

/** Markdown das notas em blocos; a interface monta os elementos (textContent), nunca HTML. */
export type NoteBlock =
  | { type: 'heading'; level: number; inline: Inline[] }
  | { type: 'paragraph'; inline: Inline[] }
  | { type: 'list'; ordered: boolean; start: number; items: NoteBlock[][] }
  | { type: 'table'; align: Align[]; head: Inline[][]; rows: Inline[][][] }
  | { type: 'code'; text: string }
  | { type: 'quote'; blocks: NoteBlock[] }
  | { type: 'rule' };

const MAX_BLOCKS = 400;
const MAX_TEXT = 4000;
const MAX_DEPTH = 6;
const MAX_ROWS = 100;
const MAX_COLS = 12;

/** Tira o HTML (blocos de script/style inteiros, comentários e tags) e as imagens. */
function stripHtml(s: string): string {
  return s
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\/?[a-z][^>]*>/gi, '');
}

function safeUrl(u: string): string | null {
  try {
    const x = new URL(u.trim());
    return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : null;
  } catch { return null; }
}

/** Junta textos vizinhos (o resultado fica menor e mais fácil de conferir). */
function merge(out: Inline[]): Inline[] {
  const r: Inline[] = [];
  for (const x of out) {
    const last = r.at(-1);
    if (x.t === 'text' && last?.t === 'text') last.text += x.text;
    else if (x.t !== 'text' || x.text) r.push(x);
  }
  return r;
}

export function parseInline(src: string, depth = 0): Inline[] {
  const s = src.slice(0, MAX_TEXT);
  const out: Inline[] = [];
  let text = '';
  const flush = () => { if (text) out.push({ t: 'text', text }); text = ''; };
  let i = 0;
  while (i < s.length) {
    const rest = s.slice(i);
    let m: RegExpMatchArray | null;
    if (rest[0] === '\\' && /^\\[\\`*_[\]()#+\-.!|>~]/.test(rest)) { text += rest[1]; i += 2; continue; }
    if ((m = rest.match(/^(`+)([\s\S]+?)\1(?!`)/))) { flush(); out.push({ t: 'code', text: m[2].trim() || m[2] }); i += m[0].length; continue; }
    if ((m = rest.match(/^!\[[^\]]*\]\([^)]*\)/))) { i += m[0].length; continue; } // imagens: fora
    if ((m = rest.match(/^\[([^\]]+)\]\(((?:[^()\s]|\([^()\s]*\))+)(?:\s+"[^"]*")?\)/))) {
      flush();
      const url = safeUrl(m[2]);
      const children = depth < MAX_DEPTH ? parseInline(m[1], depth + 1) : [{ t: 'text' as const, text: m[1] }];
      if (url) out.push({ t: 'link', url, children }); else out.push(...children);
      i += m[0].length; continue;
    }
    if ((m = rest.match(/^<(https?:\/\/[^>\s]+)>/))) { flush(); out.push({ t: 'link', url: safeUrl(m[1]) ?? m[1], children: [{ t: 'text', text: m[1] }] }); i += m[0].length; continue; }
    if (depth < MAX_DEPTH && (m = rest.match(/^(\*\*|__)(?=\S)([\s\S]*?\S)\1/)) && (m[1] === '**' || !/\w/.test(s[i - 1] ?? ''))) {
      flush(); out.push({ t: 'strong', children: parseInline(m[2], depth + 1) }); i += m[0].length; continue;
    }
    if (depth < MAX_DEPTH && (m = rest.match(/^(\*|_)(?=\S)([\s\S]*?\S)\1(?!\1)/)) && (m[1] === '*' || (!/\w/.test(s[i - 1] ?? '') && !/\w/.test(s[i + m[0].length] ?? '')))) {
      flush(); out.push({ t: 'em', children: parseInline(m[2], depth + 1) }); i += m[0].length; continue;
    }
    text += s[i];
    i++;
  }
  flush();
  const r = merge(out);
  if (depth > 0) return r;
  // Bordas sem espaço (sobra de imagem ou tag tirada no começo/fim).
  const first = r[0];
  if (first?.t === 'text') first.text = first.text.trimStart();
  const last = r.at(-1);
  if (last?.t === 'text') last.text = last.text.trimEnd();
  return r.filter((x) => x.t !== 'text' || x.text);
}

const RE = {
  fence: /^\s{0,3}(```+|~~~+)/,
  heading: /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/,
  rule: /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/,
  item: /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/,
  quote: /^\s{0,3}>\s?(.*)$/,
  tableSep: /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/,
};

function cells(line: string): string[] {
  let l = line.trim();
  if (l.startsWith('|')) l = l.slice(1);
  if (l.endsWith('|') && !l.endsWith('\\|')) l = l.slice(0, -1);
  return l.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
}

function isTableStart(lines: string[], i: number): boolean {
  return lines[i].includes('|') && i + 1 < lines.length && lines[i + 1].includes('-') && RE.tableSep.test(lines[i + 1])
    && cells(lines[i]).length === cells(lines[i + 1]).length;
}

function startsBlock(lines: string[], i: number): boolean {
  const l = lines[i];
  return RE.fence.test(l) || RE.heading.test(l) || RE.rule.test(l) || RE.item.test(l) || RE.quote.test(l) || isTableStart(lines, i);
}

const indentOf = (l: string) => (l.match(/^\s*/)![0].replace(/\t/g, '    ')).length;

function parseBlocks(lines: string[], depth: number, budget: { n: number }): NoteBlock[] {
  const out: NoteBlock[] = [];
  let i = 0;
  const push = (b: NoteBlock) => { if (budget.n-- > 0) out.push(b); };
  while (i < lines.length && budget.n > 0) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    let m: RegExpMatchArray | null;
    if ((m = line.match(RE.fence))) {
      const fence = m[1];
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence)) body.push(lines[i++]);
      i++;
      push({ type: 'code', text: body.join('\n').slice(0, MAX_TEXT) });
      continue;
    }
    if ((m = line.match(RE.heading))) { push({ type: 'heading', level: m[1].length, inline: parseInline(m[2]) }); i++; continue; }
    if (RE.rule.test(line)) { push({ type: 'rule' }); i++; continue; }
    if (isTableStart(lines, i)) {
      const align: Align[] = cells(lines[i + 1]).slice(0, MAX_COLS).map((c) =>
        c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : c.startsWith(':') ? 'left' : null);
      const head = cells(lines[i]).slice(0, MAX_COLS).map((c) => parseInline(c));
      const rows: Inline[][][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        if (rows.length < MAX_ROWS) {
          const r = cells(lines[i]).slice(0, align.length).map((c) => parseInline(c));
          while (r.length < align.length) r.push([]);
          rows.push(r);
        }
        i++;
      }
      push({ type: 'table', align, head, rows });
      continue;
    }
    if (RE.quote.test(line)) {
      const body: string[] = [];
      while (i < lines.length && lines[i].trim() && (m = lines[i].match(RE.quote))) { body.push(m[1]); i++; }
      push(depth < MAX_DEPTH ? { type: 'quote', blocks: parseBlocks(body, depth + 1, budget) } : { type: 'paragraph', inline: parseInline(body.join(' ')) });
      continue;
    }
    if ((m = line.match(RE.item))) {
      const base = indentOf(line);
      const ordered = /\d/.test(m[2]);
      const items: string[][] = [];
      while (i < lines.length) {
        const l = lines[i];
        const im = l.match(RE.item);
        if (im && indentOf(l) <= base + 1 && /\d/.test(im[2]) === ordered) {
          items.push([' '.repeat(base + im[2].length + 1) + im[3]]);
          i++;
          continue;
        }
        if (!items.length) break;
        if (!l.trim()) {
          // Linha em branco: o item continua só se a próxima linha estiver recuada.
          const next = lines[i + 1];
          if (next !== undefined && next.trim() && indentOf(next) > base) { items.at(-1)!.push(''); i++; continue; }
          break;
        }
        if (indentOf(l) > base) { items.at(-1)!.push(l); i++; continue; }
        if (!startsBlock(lines, i) && items.at(-1)!.at(-1)?.trim()) { items.at(-1)!.push(' '.repeat(base + 2) + l.trim()); i++; continue; } // continuação preguiçosa
        break;
      }
      const start = ordered ? Number.parseInt(m[2], 10) : 1;
      const children = items.map((it) => {
        const pad = Math.min(...it.filter((x) => x.trim()).map(indentOf));
        const sub = it.map((x) => x.replace(/\t/g, '    ').slice(Math.min(pad, indentOf(x))));
        return depth < MAX_DEPTH ? parseBlocks(sub, depth + 1, budget) : [{ type: 'paragraph' as const, inline: parseInline(sub.join(' ')) }];
      });
      push({ type: 'list', ordered, start, items: children });
      continue;
    }
    // Parágrafo: linhas seguidas até uma linha em branco ou outro bloco. A quebra de linha
    // fica (como o GitHub mostra as notas de versão); a interface desenha com pre-line.
    const body: string[] = [line.trim()];
    i++;
    while (i < lines.length && lines[i].trim() && !startsBlock(lines, i)) body.push(lines[i++].trim());
    push({ type: 'paragraph', inline: parseInline(body.join(depth === 0 ? '\n' : ' ')) });
  }
  return out;
}

/** A seção `## [versão]` do CHANGELOG (sem o título), como o lançamento publica nas notas. */
export function changelogSection(md: string, version: string): string {
  const lines = md.replace(/\r/g, '').split('\n');
  const start = lines.findIndex((l) => l.startsWith(`## [${version}]`));
  if (start < 0) return '';
  const end = lines.findIndex((l, i) => i > start && l.startsWith('## ['));
  return lines.slice(start + 1, end < 0 ? undefined : end).join('\n').trim();
}

export function parseNotes(md: string): NoteBlock[] {
  const lines = stripHtml(md.replace(/\r/g, '')).split('\n');
  return parseBlocks(lines, 0, { n: MAX_BLOCKS });
}

/** O texto sem marcação (testes e leitores de tela). */
export function inlineText(xs: Inline[]): string {
  return xs.map((x) => ('text' in x ? x.text : inlineText(x.children))).join('');
}
