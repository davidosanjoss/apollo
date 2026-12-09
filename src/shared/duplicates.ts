// Abas duplicadas: mesma página aberta mais de uma vez no workspace.
import { isHomeUrl } from './types';

/** Endereço para comparar: sem o "#trecho" (a mesma página rolada em outro ponto é a mesma aba). */
export function sameTabKey(url: string): string {
  const i = url.indexOf('#');
  return i < 0 ? url : url.slice(0, i);
}

/**
 * Abas que podem fechar por serem cópias de outra (na ordem da barra). De cada página fica uma:
 * a ativa, se for uma das cópias; senão a fixada; senão a primeira. Abas fixadas nunca fecham,
 * nem a página inicial (cada "nova aba" é dela mesma).
 */
export function duplicateTabIds(tabs: { id: string; url: string; pinned: boolean }[], activeTabId: string | null): string[] {
  const byKey = new Map<string, typeof tabs>();
  for (const t of tabs) {
    if (isHomeUrl(t.url)) continue;
    const k = sameTabKey(t.url);
    byKey.set(k, [...(byKey.get(k) ?? []), t]);
  }
  const close = new Set<string>();
  for (const group of byKey.values()) {
    if (group.length < 2) continue;
    const keep = group.find((t) => t.id === activeTabId) ?? group.find((t) => t.pinned) ?? group[0];
    for (const t of group) if (t !== keep && !t.pinned) close.add(t.id);
  }
  return tabs.filter((t) => close.has(t.id)).map((t) => t.id);
}
