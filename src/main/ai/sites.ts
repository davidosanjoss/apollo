// Assistentes por assinatura: o site oficial (claude.ai, chatgpt.com, gemini.google.com) aberto
// no painel de IA, logado com a conta da pessoa na sessão do workspace. O Apollo não conversa por
// eles: só põe o conteúdo (página, trecho, captura) no campo de mensagem, como se a pessoa
// colasse. Enviar é sempre com a pessoa (Enter no próprio site).

export type AiAssistant = 'claude' | 'chatgpt' | 'gemini' | 'api';
export type AiSite = Exclude<AiAssistant, 'api'>;

export interface AiSiteInfo {
  id: AiSite;
  name: string;
  /** Endereço inicial e o de "nova conversa". */
  url: string;
  newChat: string;
  /** Campo de mensagem do site (o primeiro que existir e estiver visível). */
  composer: string[];
}

export const AI_SITES: AiSiteInfo[] = [
  { id: 'claude', name: 'Claude', url: 'https://claude.ai/new', newChat: 'https://claude.ai/new',
    composer: ['[data-testid="chat-input"]', 'div.ProseMirror[contenteditable="true"]'] },
  { id: 'chatgpt', name: 'ChatGPT', url: 'https://chatgpt.com/', newChat: 'https://chatgpt.com/',
    composer: ['#prompt-textarea', 'div.ProseMirror[contenteditable="true"]'] },
  { id: 'gemini', name: 'Gemini', url: 'https://gemini.google.com/app', newChat: 'https://gemini.google.com/app',
    composer: ['rich-textarea .ql-editor', 'div.ql-editor[contenteditable="true"]'] },
];

export const AI_ASSISTANT_NAMES: Record<AiAssistant, string> = { claude: 'Claude', chatgpt: 'ChatGPT', gemini: 'Gemini', api: 'Chave de API' };
export const DEFAULT_ASSISTANTS: AiAssistant[] = ['claude', 'chatgpt', 'gemini', 'api'];
const ALL = new Set<string>(DEFAULT_ASSISTANTS);
export const isAssistant = (v: unknown): v is AiAssistant => typeof v === 'string' && ALL.has(v);

/** Testes: endereços dos sites falsos (JSON { "claude": "http://…" }). */
function overrides(): Partial<Record<AiSite, string>> {
  try { return JSON.parse(process.env.APOLLO_TEST_AI_SITES ?? '{}') as Partial<Record<AiSite, string>>; } catch { return {}; }
}

export function siteInfo(id: AiSite): AiSiteInfo {
  const s = AI_SITES.find((x) => x.id === id)!;
  const o = overrides()[id];
  return o ? { ...s, url: o, newChat: o } : s;
}

/** Lista guardada (ordem e quais aparecem): sem repetidos nem desconhecidos; vazia = padrão. */
export function parseAssistants(raw: string | null): AiAssistant[] {
  try {
    const v = JSON.parse(raw ?? 'null') as unknown;
    if (!Array.isArray(v)) return DEFAULT_ASSISTANTS;
    const list = [...new Set(v.filter(isAssistant))];
    return list.length ? list : DEFAULT_ASSISTANTS;
  } catch {
    return DEFAULT_ASSISTANTS;
  }
}

/** Texto da página como vai para o campo de mensagem do site. */
export function pageForSite(title: string, url: string, text: string): string {
  return `Sobre esta página: ${title || url}\n${url}\n\n"""\n${text}\n"""\n\n`;
}

export function selectionForSite(url: string, text: string): string {
  return `Trecho de ${url}:\n\n"""\n${text}\n"""\n\n`;
}

/**
 * Acha o campo de mensagem (no mundo isolado da página do site): os seletores do site primeiro;
 * sem eles (o site mudou), o campo editável visível mais embaixo na tela.
 */
function finder(selectors: string[]): string {
  return `const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    let el = null;
    for (const s of ${JSON.stringify(selectors)}) {
      el = [...document.querySelectorAll(s)].find(visible) || null;
      if (el) break;
    }
    if (!el) {
      const all = [...document.querySelectorAll('textarea, [contenteditable="true"], [contenteditable=""]')].filter(visible);
      all.sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom);
      el = all[0] || null;
    }`;
}

/** Script que foca o campo de mensagem, com o cursor no fim do que já está escrito. true = achou. */
export function focusComposerScript(selectors: string[]): string {
  return `(() => {
    ${finder(selectors)}
    if (!el) return false;
    el.focus();
    if (el instanceof HTMLTextAreaElement) el.setSelectionRange(el.value.length, el.value.length);
    else { const r = document.createRange(); r.selectNodeContents(el); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
    return true;
  })()`;
}

/** Script que lê o texto do campo de mensagem (para levar a outro assistente). null = não achou. */
export function readComposerScript(selectors: string[]): string {
  return `(() => {
    ${finder(selectors)}
    if (!el) return null;
    return el instanceof HTMLTextAreaElement ? el.value : el.innerText;
  })()`;
}
