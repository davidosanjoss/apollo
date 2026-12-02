// Proxy por workspace: cada workspace pode sair pela internet por um caminho diferente
// (ex.: Trabalho pelo proxy da empresa, Pessoal direto). Sem configuração, vale o proxy do
// sistema (o comportamento de sempre). A senha do proxy fica cifrada e só sai daqui para
// responder ao pedido de autenticação do próprio proxy.
import type { ProxyConfig } from 'electron';
import type { ProxyScheme, ProxySettings } from '../shared/types';

const SCHEMES: readonly ProxyScheme[] = ['direct', 'http', 'https', 'socks5'];
const HOST = /^(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$|^\[[0-9A-Fa-f:.]+\]$/;
const BYPASS = /^[A-Za-z0-9.*:/\-[\]<>_, ]*$/;

/** Configuração vinda da UI → validada (ou null se não for válida). */
export function parseProxySettings(v: unknown): ProxySettings | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  if (!SCHEMES.includes(r.scheme as ProxyScheme)) return null;
  const scheme = r.scheme as ProxyScheme;
  const bypass = typeof r.bypass === 'string' ? r.bypass.trim() : '';
  const username = typeof r.username === 'string' ? r.username : '';
  if (bypass.length > 1000 || !BYPASS.test(bypass) || username.length > 256 || /[\r\n]/.test(username)) return null;
  if (scheme === 'direct') return { scheme, host: '', port: 0, bypass: '', username: '' };
  const host = typeof r.host === 'string' ? r.host.trim() : '';
  const port = typeof r.port === 'number' ? r.port : Number.NaN;
  if (!host || host.length > 253 || !HOST.test(host) || !Number.isInteger(port) || port < 1 || port > 65535) return null;
  return { scheme, host, port, bypass, username };
}

/** O que o Chromium recebe (session.setProxy). Sem configuração: o proxy do sistema. */
export function proxyConfig(p: ProxySettings | null): ProxyConfig {
  if (!p) return { mode: 'system' };
  if (p.scheme === 'direct') return { mode: 'direct' };
  const bypass = p.bypass.split(/[,;]/).map((s) => s.trim()).filter(Boolean);
  return {
    mode: 'fixed_servers',
    proxyRules: `${p.scheme}://${p.host}:${p.port}`,
    // O próprio computador (localhost, 127.0.0.1) nunca passa pelo proxy: regra implícita do Chromium.
    proxyBypassRules: bypass.join(','),
  };
}

/** O proxy que pediu autenticação é este? (host e porta, como o Chromium informa). */
const bareHost = (h: string) => h.toLowerCase().replace(/^\[(.*)\]$/, '$1');
export const isSameProxy = (p: ProxySettings | null, host: string, port: number) =>
  Boolean(p && p.scheme !== 'direct' && bareHost(p.host) === bareHost(host) && p.port === port);

/** Resposta de https://www.cloudflare.com/cdn-cgi/trace → IP e país vistos pelos sites. */
export function parseTrace(text: string): { ip: string | null; country: string | null } {
  const get = (k: string) => text.match(new RegExp(`^${k}=(.+)$`, 'm'))?.[1]?.trim() ?? null;
  const ip = get('ip');
  const loc = get('loc');
  return { ip: ip && /^[0-9A-Fa-f:.]{3,45}$/.test(ip) ? ip : null, country: loc && /^[A-Z]{2}$/.test(loc) ? loc : null };
}
