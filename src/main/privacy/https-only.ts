// Só conexões seguras: a navegação para http:// vira https:// antes de sair. Se o site não
// tiver HTTPS (conexão recusada, certificado inválido, volta para http), o Apollo mostra um
// aviso com "Continuar no site sem segurança", que libera aquele endereço só naquela aba.
//
// Como no Chrome (HTTPS-Upgrades), ficam de fora endereços que não têm como ter certificado
// público: localhost, IPs, nomes sem ponto ("roteador") e domínios que não são públicos
// (.local, .lan, .internal, .corp…), além de portas fora do padrão.
import { parse } from 'tldts';
import type { NetworkModule, RequestContext } from '../network';
import type { TogglesFor } from './modules';

/** Endereço https:// equivalente, ou null quando não se tenta (não é http, rede local…). */
export function httpsUpgrade(url: string, anyPort = false): string | null {
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== 'http:' || (u.port && !anyPort)) return null;
  if (!upgradableHost(u.hostname)) return null;
  u.protocol = 'https:';
  return u.toString();
}

function upgradableHost(host: string): boolean {
  if (!host.includes('.') || host.startsWith('[')) return false; // sem ponto, IPv6
  const p = parse(host, { allowPrivateDomains: true });
  if (p.isIp || host === 'localhost' || host.endsWith('.localhost')) return false;
  // Só domínios públicos de verdade (a lista de sufixos conhece o final): .local, .lan… não.
  return Boolean(p.domain) && (p.isIcann === true || p.isPrivate === true);
}

const hostOf = (url: string) => { try { return new URL(url).host; } catch { return ''; } };

/** Erros que não dizem nada sobre HTTPS (sem internet, nome não existe): página de erro comum. */
const NOT_HTTPS_RELATED = new Set([-105 /* NAME_NOT_RESOLVED */, -106 /* INTERNET_DISCONNECTED */, -3 /* ABORTED */]);
/** Volta para http logo depois de subir para https = o site redireciona de volta: não tem HTTPS. */
const LOOP_MS = 10_000;

export const HTTPS_WARNING_KIND = 'https';

/** Página de aviso (apollo://error) para um endereço http sem versão segura. */
export const httpsWarningUrl = (httpUrl: string) =>
  `apollo://error/?${new URLSearchParams({ kind: HTTPS_WARNING_KIND, url: httpUrl })}`;

/** Estado por aba: o que foi trocado para https, o que o usuário liberou e o aviso aberto. */
export class HttpsUpgrades {
  private readonly last = new Map<string, { http: string; https: string; at: number }>();
  private readonly allowed = new Map<string, Set<string>>();
  /** Aviso aberto na aba: o endereço http que o botão "continuar" pode abrir. */
  private readonly warning = new Map<string, string>();

  constructor(private readonly now: () => number = Date.now) {}

  /**
   * Navegação principal da aba para `url`. Devolve o https:// para onde redirecionar,
   * 'warn' (o site acabou de voltar para http: mostrar o aviso) ou null (segue).
   */
  decide(tabId: string | null, url: string, anyPort = false): string | 'warn' | null {
    const up = httpsUpgrade(url, anyPort);
    if (!up) return null;
    if (tabId) {
      const host = hostOf(url);
      if (this.allowed.get(tabId)?.has(host)) return null;
      // Clique em "continuar" no aviso: libera o endereço nesta aba.
      if (this.warning.get(tabId) === url) {
        this.warning.delete(tabId);
        this.allow(tabId, host);
        return null;
      }
      const prev = this.last.get(tabId);
      if (prev && prev.http === url && this.now() - prev.at < LOOP_MS) { this.last.delete(tabId); return 'warn'; }
      this.last.set(tabId, { http: url, https: up, at: this.now() });
    }
    return up;
  }

  /** A carga principal falhou: se era um endereço que o Apollo subiu para https, o aviso. */
  failed(tabId: string, url: string, code: number): string | null {
    const prev = this.last.get(tabId);
    if (!prev || prev.https !== url || NOT_HTTPS_RELATED.has(code)) return null;
    this.last.delete(tabId);
    return httpsWarningUrl(prev.http);
  }

  /** A aba mostrou uma página: guarda o aviso aberto (ou esquece o anterior). */
  navigated(tabId: string, url: string): void {
    this.warning.delete(tabId);
    if (!url.startsWith('apollo://error/')) return;
    const q = new URL(url).searchParams;
    const target = q.get('url');
    if (q.get('kind') === HTTPS_WARNING_KIND && target && httpsUpgrade(target, true)) this.warning.set(tabId, target);
  }

  allow(tabId: string, host: string): void {
    const s = this.allowed.get(tabId) ?? new Set<string>();
    s.add(host);
    this.allowed.set(tabId, s);
  }

  forget(tabId: string): void {
    this.last.delete(tabId);
    this.allowed.delete(tabId);
    this.warning.delete(tabId);
  }
}

/** Módulo do pipeline: só a navegação principal (GET), conforme a regra do site de destino. */
export function httpsOnlyModule(decide: HttpsUpgrades['decide'], togglesFor: TogglesFor,
  onWarn: (ctx: RequestContext, httpUrl: string) => void, anyPort = false): NetworkModule {
  return {
    name: 'https-only',
    onBeforeRequest(details, ctx) {
      if (details.resourceType !== 'mainFrame' || details.method !== 'GET') return undefined;
      if (!details.url.startsWith('http:') || !togglesFor(ctx, details.url).httpsOnly) return undefined;
      const r = decide(ctx.tabId, details.url, anyPort);
      if (r === 'warn') { onWarn(ctx, details.url); return { cancel: true }; }
      return r ? { redirectURL: r } : undefined;
    },
  };
}
