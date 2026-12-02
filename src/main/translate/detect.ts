// Idioma da página, sem mandar nada a lugar nenhum: as palavras mais comuns de cada idioma
// que a tradução local conhece, contadas numa amostra do texto. O atributo lang da página
// ajuda, mas muitos sites deixam "en" do modelo do site em páginas de outro idioma.
const STOPWORDS: Record<string, string> = {
  en: 'the and of to is in that it for you with on are this was be have not from by',
  pt: 'não uma para com os do da em um é são mais como mas foi você pelo pela isso também',
  es: 'el la los las y en un una es por para con no se del al más pero esta muy',
  fr: 'le la les des et est un une du en que qui pour pas dans sur au avec ce',
  de: 'der die und das ist nicht ein eine zu den mit von sie auf für im dem sich auch',
  it: 'il di che la un una per non è del della sono con si gli le ma come anche',
  nl: 'de het een en van is niet dat op te voor met zijn die er ook aan wordt maar',
  pl: 'i w nie na się z do to że jest jak ale co po tak od za są dla',
  ru: 'и в не на что с по как это для к из у о же от так его но все',
  uk: 'і в не на що з до як це для у та від його але по ми ви вона бути',
  cs: 'a je se na v že to s z do jsou pro není jak ale by o k také po',
  bg: 'и в на да се е за не от с че по са като това той но ще към при',
  et: 'ja on ei et see ka oli mis kui aga ta nad siis ning oma või kes seda tema nii',
  fa: 'و در به از که این را با است برای آن یک تا بر هم شود می ها کرد نیز',
  is: 'og að er í á sem ekki það við til með um en af var hann fyrir eru þú hún',
  nb: 'og i det er som på en til med for av ikke at har den de et om var jeg',
  nn: 'og i det er som på ein til med for av ikkje at har dei eg om var ho frå',
};
const SETS = Object.fromEntries(Object.entries(STOPWORDS).map(([k, v]) => [k, new Set(v.split(' '))]));

export const SUPPORTED = Object.keys(STOPWORDS);

/** "pt-BR" → "pt"; "no" → "nb"; o que a tradução não conhece → null. */
export function normalizeLang(tag: string | null | undefined): string | null {
  const base = (tag ?? '').trim().toLowerCase().split(/[-_]/)[0];
  const code = base === 'no' ? 'nb' : base;
  return SUPPORTED.includes(code) ? code : null;
}

/**
 * Idioma do texto (ou null se não der para saber). Precisa de um mínimo de palavras e de
 * uma vantagem clara sobre o segundo colocado; no empate, vale o lang da página.
 */
export function detectLanguage(text: string, htmlLang?: string | null): string | null {
  const declared = normalizeLang(htmlLang);
  const words = text.toLowerCase().match(/[\p{L}']+/gu)?.slice(0, 2000) ?? [];
  if (words.length < 20) return declared;
  const scores = SUPPORTED.map((lang) => ({ lang, n: words.reduce((acc, w) => acc + (SETS[lang].has(w) ? 1 : 0), 0) }))
    .sort((a, b) => b.n - a.n);
  const [best, second] = scores;
  if (best.n < Math.max(4, words.length * 0.05)) return declared; // pouca palavra comum: não confia
  if (declared && scores.find((s) => s.lang === declared)!.n >= best.n * 0.8) return declared;
  return best.n >= second.n * 1.3 ? best.lang : declared;
}
