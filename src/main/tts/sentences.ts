// Divide o texto em trechos curtos para a voz: cada um vira um áudio, sintetizado enquanto o
// anterior toca (o primeiro começa rápido e dá para pular para trás e para a frente).

/** Trecho mais longo mandado de uma vez (caracteres). */
export const MAX_CHUNK = 280;
/** Texto mais longo lido (caracteres); o resto fica de fora. */
export const MAX_TEXT = 200_000;

const ABBREV = /\b(sr|sra|srta|dr|dra|prof|profa|av|ex|etc|p|pág|nº|n|vs|mr|mrs|ms|st|jr|e\.g|i\.e|vol|cap|fig)\.$/i;

/** Frases do parágrafo (quebra depois de . ! ? … seguidos de espaço e maiúscula/número/aspas). */
function sentencesOf(par: string): string[] {
  const out: string[] = [];
  const re = /[.!?…]+["'”’)\]]*\s+(?=["'“‘(\[¿¡]?[\p{Lu}\p{N}])/gu;
  let start = 0;
  for (const m of par.matchAll(re)) {
    const end = m.index! + m[0].length;
    const piece = par.slice(start, end).trim();
    if (ABBREV.test(piece)) continue; // "Dr. Silva" não termina a frase
    out.push(piece);
    start = end;
  }
  const rest = par.slice(start).trim();
  if (rest) out.push(rest);
  return out;
}

/** Frase longa demais: corta em vírgulas/ponto e vírgula, e em último caso nos espaços. */
function shorten(s: string): string[] {
  if (s.length <= MAX_CHUNK) return [s];
  const out: string[] = [];
  let cur = '';
  for (const part of s.split(/(?<=[,;:—–])\s+|\s+/)) {
    if (cur && cur.length + 1 + part.length > MAX_CHUNK) { out.push(cur); cur = part; } else cur = cur ? `${cur} ${part}` : part;
  }
  if (cur) out.push(cur);
  return out.flatMap((p) => (p.length > MAX_CHUNK ? p.match(new RegExp(`.{1,${MAX_CHUNK}}`, 'gsu')) ?? [] : [p]));
}

/** Trechos para ler, na ordem (sem os vazios e sem os que não têm letra nem número). */
export function splitSentences(text: string): string[] {
  return text.slice(0, MAX_TEXT).split(/\n\s*\n|\n(?=\s*[-•*\d])/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .flatMap(sentencesOf)
    .flatMap(shorten)
    .filter((s) => /[\p{L}\p{N}]/u.test(s));
}
