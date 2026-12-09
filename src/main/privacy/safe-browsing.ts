// Aviso de sites perigosos (como o Safe Browsing do Chrome e o SmartScreen do Edge), com as
// listas públicas que o uBlock Origin usa: Phishing URL Blocklist (OpenPhish, PhishTank, IPThreat)
// e Malicious URL Blocklist (URLhaus), do projeto malware-filter.
//
// Tudo no computador: o Apollo baixa as listas inteiras (nenhum endereço visitado sai daqui)
// a cada 12 h, direto da fonte (parte dos dados é só para uso não comercial, por isso não vão
// embutidas no instalador). Abrir um endereço da lista mostra um aviso no lugar da página, com
// "Voltar" e "Continuar mesmo assim" (libera aquele site só naquela aba).
import fs from 'node:fs';
import path from 'node:path';
import type { NetworkModule, RequestContext } from '../network';

export type Threat = 'phishing' | 'malware';
export const THREATS: Threat[] = ['phishing', 'malware'];

export const THREAT_SOURCES: Record<Threat, string> = {
  phishing: 'https://malware-filter.gitlab.io/phishing-filter/phishing-filter.txt',
  // Só os domínios inteiros (a lista completa, com cada arquivo, tem 20 MB).
  malware: 'https://malware-filter.gitlab.io/urlhaus-filter/urlhaus-filter-domains-online.txt',
};

const REFRESH_MS = 12 * 3600_000;

/** Lista em memória: domínios inteiros e, por domínio, começos de endereço perigosos. */
export interface ThreatList {
  hosts: Set<string>;
  urls: Map<string, string[]>;
}

export const emptyList = (): ThreatList => ({ hosts: new Set(), urls: new Map() });

/**
 * Lê a lista (formato do uBlock): "dominio.com" ou "||dominio.com^" = o domínio inteiro;
 * "||dominio.com/caminho^$all" = endereços que começam assim. Comentários (!) e regras de
 * exceção ficam de fora.
 */
export function parseThreatList(text: string): ThreatList {
  const list = emptyList();
  for (let line of text.split('\n')) {
    line = line.trim();
    if (!line || line.startsWith('!') || line.startsWith('#') || line.startsWith('@@') || line.includes('##')) continue;
    line = line.replace(/\$[^/]*$/, '').replace(/&amp;/g, '&');
    if (line.startsWith('||')) line = line.slice(2);
    if (line.endsWith('^')) line = line.slice(0, -1);
    const slash = line.indexOf('/');
    // A porta não conta (o mesmo site em qualquer porta).
    const host = (slash < 0 ? line : line.slice(0, slash)).toLowerCase().replace(/:\d+$/, '');
    if (!/^[a-z0-9.-]+$/.test(host) || !host.includes('.')) continue;
    if (slash < 0) { list.hosts.add(host); continue; }
    const rest = line.slice(slash);
    const arr = list.urls.get(host);
    if (arr) arr.push(rest); else list.urls.set(host, [rest]);
  }
  return list;
}

/** O domínio e os de cima ("a.b.exemplo.com" → a.b.exemplo.com, b.exemplo.com, exemplo.com). */
export function hostAndParents(host: string): string[] {
  const parts = host.split('.');
  const out: string[] = [];
  for (let i = 0; i < parts.length - 1; i++) out.push(parts.slice(i).join('.'));
  return out;
}

export function matches(list: ThreatList, url: string): boolean {
  let u: URL;
  try { u = new URL(url); } catch { return false; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  const pathAndQuery = u.pathname + u.search;
  for (const h of hostAndParents(host)) {
    if (list.hosts.has(h)) return true;
    const prefixes = list.urls.get(h);
    if (prefixes?.some((p) => pathAndQuery.startsWith(p))) return true;
  }
  return false;
}

export const DANGER_WARNING_KIND = 'danger';

/** Página de aviso (apollo://error) para um endereço perigoso. */
export const dangerWarningUrl = (url: string, threat: Threat) =>
  `apollo://error/?${new URLSearchParams({ kind: DANGER_WARNING_KIND, threat, url })}`;

/** O botão "continuar" do aviso abre apollo://error/continue?url=… (o Apollo intercepta). */
export const DANGER_CONTINUE_PREFIX = 'apollo://error/continue?';

const hostOf = (url: string) => { try { return new URL(url).hostname; } catch { return ''; } };

/** Listas e estado por aba (aviso aberto, sites liberados com "continuar mesmo assim"). */
export class SafeBrowsing {
  private lists: Record<Threat, ThreatList> = { phishing: emptyList(), malware: emptyList() };
  private readonly allowed = new Map<string, Set<string>>();
  private readonly warning = new Map<string, string>();
  /** Clique em "continuar" no aviso aberto: a próxima navegação para esse endereço passa. */
  private readonly continuing = new Map<string, string>();

  setLists(lists: Partial<Record<Threat, ThreatList>>): void {
    this.lists = { ...this.lists, ...lists };
  }

  /** De qual lista o endereço é (phishing antes: o aviso mais específico). */
  threatOf(url: string): Threat | null {
    for (const t of THREATS) if (matches(this.lists[t], url)) return t;
    return null;
  }

  /** Navegação da aba para `url`: a ameaça a avisar, ou null (segue). */
  decide(tabId: string | null, url: string): Threat | null {
    const threat = this.threatOf(url);
    if (!threat || !tabId) return threat;
    const host = hostOf(url);
    if (this.allowed.get(tabId)?.has(host)) return null;
    // "Continuar mesmo assim" no aviso aberto: libera o site nesta aba. Só o clique no botão
    // conta (voltar no histórico até a navegação cancelada não é "continuar").
    if (this.continuing.get(tabId) === url) {
      this.continuing.delete(tabId);
      this.warning.delete(tabId);
      const s = this.allowed.get(tabId) ?? new Set<string>();
      s.add(host);
      this.allowed.set(tabId, s);
      return null;
    }
    return threat;
  }

  /** A aba mostrou uma página: guarda o aviso aberto (o único que o "continuar" vale). */
  navigated(tabId: string, url: string): void {
    this.warning.delete(tabId);
    if (!url.startsWith('apollo://error/')) return;
    const q = new URL(url).searchParams;
    const target = q.get('url');
    if (q.get('kind') === DANGER_WARNING_KIND && target && /^https?:/i.test(target)) this.warning.set(tabId, target);
  }

  /** A própria página de aviso pediu para abrir `target` (clique em "continuar"). */
  continueFrom(tabId: string, pageUrl: string, target: string): boolean {
    if (!pageUrl.startsWith('apollo://error/') || this.warning.get(tabId) !== target) return false;
    this.continuing.set(tabId, target);
    return true;
  }

  forget(tabId: string): void {
    this.allowed.delete(tabId);
    this.warning.delete(tabId);
    this.continuing.delete(tabId);
  }
}

/**
 * Módulo do pipeline. Página principal perigosa: cancela e avisa (a aba mostra o aviso).
 * Frame ou download de um domínio perigoso dentro de outra página: só cancela.
 */
export function safeBrowsingModule(get: () => SafeBrowsing | null, onWarn: (ctx: RequestContext, url: string, threat: Threat) => void): NetworkModule {
  return {
    name: 'safe-browsing',
    onBeforeRequest(details, ctx) {
      const sb = get();
      if (!sb) return undefined;
      if (details.resourceType === 'mainFrame') {
        const threat = sb.decide(ctx.tabId, details.url);
        if (!threat) return undefined;
        onWarn(ctx, details.url, threat);
        return { cancel: true };
      }
      if (details.resourceType === 'subFrame' && sb.threatOf(details.url)) return { cancel: true };
      return undefined;
    },
  };
}

// ------------------------------------------------------------ listas no disco

const dir = (userData: string) => path.join(userData, 'safe-browsing');
const file = (userData: string, t: Threat) => path.join(dir(userData), `${t}.txt`);

/** Listas de teste (APOLLO_TEST_SAFE_BROWSING = JSON { phishing: arquivo, malware: arquivo }). */
function testLists(): Partial<Record<Threat, string>> | null {
  const raw = process.env.APOLLO_TEST_SAFE_BROWSING;
  return raw ? JSON.parse(raw) as Partial<Record<Threat, string>> : null;
}

/** Lê as listas já baixadas (ou as de teste). Lista ausente = vazia, nunca falha. */
export function loadThreatLists(userData: string): Record<Threat, ThreatList> {
  const test = testLists();
  const read = (t: Threat) => {
    try { return parseThreatList(fs.readFileSync(test ? test[t] ?? '' : file(userData, t), 'utf8')); } catch { return emptyList(); }
  };
  return { phishing: read('phishing'), malware: read('malware') };
}

const age = (f: string) => { try { return Date.now() - fs.statSync(f).mtimeMs; } catch { return Infinity; } };

/** Baixa as listas vencidas (mais de 12 h) e devolve as novas. Falha = fica com a anterior. */
export async function refreshThreatLists(userData: string, fetchFn: typeof fetch = fetch): Promise<Partial<Record<Threat, ThreatList>>> {
  const out: Partial<Record<Threat, ThreatList>> = {};
  fs.mkdirSync(dir(userData), { recursive: true });
  for (const t of THREATS) {
    const f = file(userData, t);
    if (age(f) < REFRESH_MS) continue;
    try {
      const res = await fetchFn(THREAT_SOURCES[t], { signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      const list = parseThreatList(text);
      // Uma resposta vazia ou estranha nunca apaga a lista boa que já existe.
      if (list.hosts.size + list.urls.size < 10) throw new Error('lista vazia');
      fs.writeFileSync(f, text);
      out[t] = list;
    } catch (err) {
      console.warn(`[apollo] não consegui atualizar a lista de ${t}: ${(err as Error).message}`);
    }
  }
  return out;
}

/** Primeira verificação 20 s depois de abrir; depois a cada hora (só baixa o que venceu). */
export function scheduleThreatUpdates(userData: string, apply: (lists: Partial<Record<Threat, ThreatList>>) => void): void {
  if (testLists()) return;
  const check = async () => {
    const lists = await refreshThreatLists(userData);
    if (Object.keys(lists).length) apply(lists);
  };
  setTimeout(() => void check(), 20_000).unref();
  setInterval(() => void check(), 3600_000).unref();
}
