// Menu da chave na barra de endereço (modelo puro; o Browser converte em menu nativo).
import type { MenuModelItem } from '../menu-model';
import type { VaultCard, VaultIdentity, VaultLogin } from './vault';

/** Gerar senha não precisa do cofre (é local). */
/** Códigos de verificação: a lista e cadastrar o autenticador do site (só com o cofre aberto). */
const AUTHENTICATOR: MenuModelItem[] = [
  { kind: 'separator' },
  { kind: 'action', label: 'Códigos de verificação…', enabled: true, command: { type: 'vault:totp-codes', open: true } },
  { kind: 'action', label: 'Configurar app autenticador desta página…', enabled: true, command: { type: 'totp:scan' } },
];

const GENERATE: MenuModelItem[] = [
  { kind: 'separator' },
  { kind: 'action', label: 'Gerar senha e preencher', enabled: true, command: { type: 'vault:generate', fill: true } },
  { kind: 'action', label: 'Gerar senha e copiar', enabled: true, command: { type: 'vault:generate', fill: false } },
];

export interface Wallet { cards: VaultCard[]; identities: VaultIdentity[] }

/** Cartões e endereços (identidades) do cofre: preencher na página ou copiar. */
/** secure = página https (ou do próprio computador): cartão só se preenche nelas, como nos outros navegadores. */
export function walletMenu(w: Wallet, secure = true): MenuModelItem[] {
  const out: MenuModelItem[] = [];
  if (w.cards.length) {
    out.push({ kind: 'separator' }, { kind: 'info', label: 'Cartões' });
    for (const c of w.cards) {
      const tail = [c.brand, c.last4 ? `•••• ${c.last4}` : null].filter(Boolean).join(' ');
      out.push({
        kind: 'submenu',
        label: tail ? `${c.name} — ${tail}` : c.name,
        items: [
          { kind: 'action', label: secure ? 'Preencher' : 'Preencher (só em páginas seguras, https)', enabled: secure, command: { type: 'vault:fill-card', itemId: c.id } },
          { kind: 'separator' },
          { kind: 'action', label: 'Copiar número', enabled: c.last4 !== null, command: { type: 'vault:copy', itemId: c.id, what: 'card-number' } },
          { kind: 'action', label: 'Copiar código de segurança', enabled: true, command: { type: 'vault:copy', itemId: c.id, what: 'card-code' } },
        ],
      });
    }
  }
  if (w.identities.length) {
    out.push({ kind: 'separator' }, { kind: 'info', label: 'Endereços e dados pessoais' });
    for (const i of w.identities) {
      out.push({ kind: 'action', label: `Preencher: ${i.summary ? `${i.name} — ${i.summary}` : i.name}`, enabled: true,
        command: { type: 'vault:fill-identity', itemId: i.id } });
    }
  }
  return out;
}

/** O site está esperando um login com passkey ("condicional"): as passkeys dele, no topo. */
export type PasskeyOption = { id: string; label: string };

export function vaultMenu(status: 'disconnected' | 'locked' | 'unlocked', matches: VaultLogin[], site: string, passkeys: PasskeyOption[] = [],
  wallet: Wallet = { cards: [], identities: [] }, secure = true): MenuModelItem[] {
  const pk: MenuModelItem[] = passkeys.length ? [
    ...passkeys.map((p): MenuModelItem => ({ kind: 'action', label: `Entrar com passkey — ${p.label}`, enabled: true, command: { type: 'passkey:use', optionId: p.id } })),
    { kind: 'separator' },
  ] : [];
  if (status === 'disconnected') return [{ kind: 'action', label: 'Conectar o Bitwarden…', enabled: true, command: { type: 'vault:open' } }, ...GENERATE];
  if (status === 'locked') {
    return [{ kind: 'info', label: 'Cofre bloqueado' }, { kind: 'action', label: 'Desbloquear…', enabled: true, command: { type: 'vault:open' } }, ...GENERATE];
  }
  if (!matches.length) return [...pk, { kind: 'info', label: `Nenhum login salvo para ${site}` }, ...walletMenu(wallet, secure), ...AUTHENTICATOR, ...GENERATE];
  return [
    ...pk,
    { kind: 'info', label: `Logins para ${site}` },
    { kind: 'separator' },
    ...matches.map((l): MenuModelItem => ({
      kind: 'submenu',
      label: l.username ? `${l.name} — ${l.username}` : l.name,
      items: [
        { kind: 'action', label: 'Preencher', enabled: true, command: { type: 'vault:fill', itemId: l.id } },
        { kind: 'separator' },
        { kind: 'action', label: 'Copiar usuário', enabled: Boolean(l.username), command: { type: 'vault:copy', itemId: l.id, what: 'username' } },
        { kind: 'action', label: 'Copiar senha', enabled: true, command: { type: 'vault:copy', itemId: l.id, what: 'password' } },
        ...(l.hasTotp ? [
          { kind: 'action' as const, label: 'Preencher código de verificação', enabled: true, command: { type: 'vault:fill-totp' as const, itemId: l.id } },
          { kind: 'action' as const, label: 'Copiar código de verificação (TOTP)', enabled: true,
            command: { type: 'vault:copy' as const, itemId: l.id, what: 'totp' as const } }] : []),
      ],
    })),
    ...walletMenu(wallet, secure),
    ...AUTHENTICATOR,
    ...GENERATE,
  ];
}

/** Página segura para preencher cartão: https, ou do próprio computador (localhost). */
export function securePage(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || (u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname));
  } catch {
    return false;
  }
}
