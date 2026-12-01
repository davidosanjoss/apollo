// Apagar os dados de um site ao fechar: cookies, armazenamento local, IndexedDB, service
// workers e cache do site somem quando a última aba dele (no workspace) fecha, e ao fechar
// o Apollo. Vale para os sites marcados (escudo → "Apagar dados deste site ao fechar") ou
// para tudo, se ligado no workspace/global, menos os sites marcados como exceção.
import type { Session } from 'electron';
import { isIP } from 'node:net';
import { siteOf } from './rules';

export interface ClearDeps {
  /** Regra resolvida para o site no workspace. */
  shouldClear(workspaceId: string, site: string): boolean;
  /** Sites com aba aberta no workspace (inclusive hibernadas). */
  openSites(workspaceId: string): Set<string>;
  /** Sessão do workspace, só se já foi aberta nesta execução (null = nada a limpar). */
  session(workspaceId: string): Session | null;
}

/** Espera depois de fechar/sair do site: um redirecionamento ou recarga não apaga nada. */
const SETTLE_MS = 3000;

const DATA_TYPES = ['localStorage', 'indexedDB', 'serviceWorkers', 'cache', 'fileSystems', 'webSQL', 'backgroundFetch'] as const;

/** Nunca prender o fechamento do Apollo esperando a limpeza. */
const CLEAR_TIMEOUT_MS = 5000;

const siteOfHost = (host: string) => siteOf(`https://${host.replace(/^\./, '')}/`);

const validOrigin = (o: string) => { try { return new URL(o).origin === o; } catch { return false; } };

/** Apaga tudo de um site numa sessão. Devolve quantos cookies foram removidos. */
export async function clearSite(ses: Session, site: string, extraHosts: Iterable<string> = []): Promise<number> {
  const cookies = (await ses.cookies.get({})).filter((c) => c.domain && siteOfHost(c.domain) === site);
  // "www." só em domínio (www.127.0.0.1 não existe, e uma origem inválida derruba a chamada).
  const hosts = new Set<string>([site, ...(isIP(site) ? [] : [`www.${site}`]), ...extraHosts]);
  for (const c of cookies) hosts.add(c.domain!.replace(/^\./, ''));
  // Armazenamento antes, cookies por último: sem cookie do site = o site foi todo apagado.
  const origins = [...hosts].flatMap((h) => [`https://${h}`, `http://${h}`]).filter(validOrigin);
  const clear = ses.clearData({ dataTypes: [...DATA_TYPES], origins }).catch(() => {});
  await Promise.race([clear, new Promise((r) => setTimeout(r, CLEAR_TIMEOUT_MS).unref?.())]);
  for (const c of cookies) {
    const host = c.domain!.replace(/^\./, '');
    await ses.cookies.remove(`${c.secure ? 'https' : 'http'}://${host}${c.path || '/'}`, c.name).catch(() => {});
  }
  return cookies.length;
}

export class SiteDataCleaner {
  /** Sites (e os hosts, com porta, de cada um) que as abas abriram nesta execução, por workspace. */
  private readonly touched = new Map<string, Map<string, Set<string>>>();
  private readonly timers = new Map<string, NodeJS.Timeout>();

  constructor(private readonly deps: ClearDeps, private readonly settleMs = SETTLE_MS) {}

  /** A aba mostrou uma página (o site passa a ter dados). */
  touch(workspaceId: string, url: string): void {
    const site = siteOf(url);
    if (!site) return;
    const ws = this.touched.get(workspaceId) ?? new Map<string, Set<string>>();
    const hosts = ws.get(site) ?? new Set<string>();
    try { hosts.add(new URL(url).host); } catch { /* sem host */ } // com a porta: a origem inclui
    ws.set(site, hosts);
    this.touched.set(workspaceId, ws);
  }

  /** Uma aba fechou ou saiu de um site: confere (logo depois) o que ficou sem aba. */
  schedule(workspaceId: string): void {
    clearTimeout(this.timers.get(workspaceId));
    const t = setTimeout(() => { this.timers.delete(workspaceId); void this.check(workspaceId); }, this.settleMs);
    t.unref?.();
    this.timers.set(workspaceId, t);
  }

  /** Apaga os sites marcados que não têm mais aba aberta. */
  async check(workspaceId: string): Promise<string[]> {
    const ses = this.deps.session(workspaceId);
    const ws = this.touched.get(workspaceId);
    if (!ses || !ws) return [];
    const open = this.deps.openSites(workspaceId);
    const done: string[] = [];
    for (const [site, hosts] of [...ws]) {
      if (open.has(site) || !this.deps.shouldClear(workspaceId, site)) continue;
      ws.delete(site);
      await clearSite(ses, site, hosts);
      done.push(site);
    }
    return done;
  }

  /**
   * Varredura completa: todos os sites com cookies na sessão (e os abertos nesta execução).
   * Ao fechar o Apollo (`keepOpen` = false) e ao abrir o workspace (o que sobrou de uma queda).
   */
  async sweep(workspaceId: string, keepOpen: boolean): Promise<string[]> {
    const ses = this.deps.session(workspaceId);
    if (!ses) return [];
    clearTimeout(this.timers.get(workspaceId));
    const touched = this.touched.get(workspaceId) ?? new Map<string, Set<string>>();
    const sites = new Set<string>(touched.keys());
    for (const c of await ses.cookies.get({}).catch(() => [])) {
      const s = c.domain ? siteOfHost(c.domain) : null;
      if (s) sites.add(s);
    }
    const open = keepOpen ? this.deps.openSites(workspaceId) : new Set<string>();
    const done: string[] = [];
    for (const site of sites) {
      if (open.has(site) || !this.deps.shouldClear(workspaceId, site)) continue;
      await clearSite(ses, site, touched.get(site) ?? []);
      touched.delete(site);
      done.push(site);
    }
    return done;
  }
}
