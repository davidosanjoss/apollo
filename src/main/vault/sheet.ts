// Janela da chave (Bitwarden) no visual do protótipo: o mesmo conteúdo do menu da chave
// (vault/menu.ts), desenhado como folha por cima da página (src/main/sheet.ts). Puro (testável).
import type { MenuModelItem } from '../menu-model';
import type { SheetAction, SheetModel, SheetRow, UiCommand } from '../../shared/types';
import type { VaultLogin } from './vault';

/** Cor fixa por nome (o quadradinho com a letra), a mesma paleta do histórico na interface. */
const COLORS = ['#E0742B', '#C9453A', '#D9A520', '#2E9E5B', '#2F6FEB', '#7C5CE0', '#1F9AA8', '#B84C8E'];
export function markColor(name: string): string {
  let h = 0;
  for (const c of name.toLowerCase()) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return COLORS[h % COLORS.length];
}
const letter = (name: string) => ([...name.trim()][0] ?? '?').toUpperCase();

export interface VaultSheetInput {
  status: 'disconnected' | 'locked' | 'unlocked';
  email: string | null;
  lastSync: number | null;
  lockAfterMin: number;
  /** O menu da chave (vaultMenu): cada item vira uma linha. */
  items: MenuModelItem[];
  /** Os outros logins do cofre (de outros sites): só aparecem ao buscar, para copiar. */
  others: VaultLogin[];
  now: number;
}

const lockLabel = (m: number) => (m < 60 ? `${m} min` : m === 60 ? '1 hora' : `${m / 60} horas`);

export function vaultSheet(o: VaultSheetInput): { model: SheetModel; commands: Map<string, UiCommand> } {
  const commands = new Map<string, UiCommand>();
  let n = 0;
  const key = (cmd: UiCommand) => { const k = `k${n++}`; commands.set(k, cmd); return k; };
  const action = (label: string, cmd: UiCommand, enabled = true, primary = false): SheetAction =>
    ({ key: key(cmd), label, enabled, primary });

  const sections: SheetModel['sections'] = [];
  let current: { title?: string; rows: SheetRow[] } = { rows: [] };
  let pending: string | null = null;
  const close = () => { if (current.rows.length) sections.push(current); current = { rows: [] }; };
  const flushPending = () => {
    // Aviso sem linhas embaixo ("Nenhum login salvo…", "Cofre bloqueado"): vira uma linha de texto.
    if (pending === null) return;
    close();
    current.rows.push({ key: `i${n++}`, name: pending, dim: false });
    pending = null;
  };
  const addRow = (row: SheetRow) => {
    if (pending !== null) { close(); current.title = pending; pending = null; }
    current.rows.push(row);
  };

  for (const item of o.items) {
    switch (item.kind) {
      // Título da seção seguinte ("Logins para…", "Cartões"); avisos ("Nenhum login…", "Cofre bloqueado") viram texto.
      case 'info': flushPending(); pending = item.label; if (/^(Nenhum|Cofre)/.test(item.label)) flushPending(); break;
      case 'separator': if (pending === null) close(); break;
      case 'action': case 'check': case 'radio': {
        const enabled = item.kind === 'radio' || item.enabled;
        const k = enabled ? key(item.command) : undefined;
        addRow({ key: `r${n++}`, name: item.label, open: k, dim: !enabled });
        break;
      }
      case 'submenu': {
        const [name, ...rest] = item.label.split(' — ');
        const acts = item.items.filter((i): i is Extract<MenuModelItem, { kind: 'action' }> => i.kind === 'action');
        const main = acts.find((a) => a.label.startsWith('Preencher') && a.enabled) ?? null;
        addRow({
          key: `r${n++}`,
          name,
          sub: rest.join(' — ') || undefined,
          mark: { text: letter(name), color: markColor(name) },
          button: main ? action('Preencher', main.command, true, true) : undefined,
          more: acts.filter((a) => a !== main).map((a) => action(a.label, a.command, a.enabled)),
        });
        break;
      }
    }
  }
  flushPending();
  close();

  if (o.status === 'unlocked' && o.others.length) {
    sections.push({
      title: 'Outros logins do cofre',
      rows: o.others.map((l): SheetRow => ({
        key: `o${n++}`,
        name: l.name,
        sub: l.username ?? undefined,
        mark: { text: letter(l.name), color: markColor(l.name) },
        searchOnly: true,
        button: action('Copiar senha', { type: 'vault:copy', itemId: l.id, what: 'password' }),
        more: [
          action('Copiar usuário', { type: 'vault:copy', itemId: l.id, what: 'username' }, Boolean(l.username)),
          ...(l.hasTotp ? [action('Copiar código de verificação (TOTP)', { type: 'vault:copy', itemId: l.id, what: 'totp' })] : []),
        ],
      })),
    });
  }

  const sub = o.status === 'disconnected' ? 'Não conectado'
    : `${o.email ?? 'Sua conta'} · ${o.status === 'unlocked' ? 'desbloqueado' : 'bloqueado'}`;
  const sameDay = o.lastSync !== null && new Date(o.lastSync).toDateString() === new Date(o.now).toDateString();
  const synced = o.lastSync === null ? 'Ainda não sincronizado'
    : sameDay ? `Sincronizado às ${new Date(o.lastSync).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
      : `Sincronizado em ${new Date(o.lastSync).toLocaleDateString('pt-BR')}`;
  const model: SheetModel = {
    title: 'Bitwarden',
    sub,
    badge: 'shield',
    head: o.status === 'unlocked' ? action('Bloquear', { type: 'vault:lock' }) : undefined,
    search: o.status === 'unlocked' ? 'Buscar no cofre' : undefined,
    sections,
    footer: o.status === 'unlocked' ? [synced, o.lockAfterMin > 0 ? `Bloqueia após ${lockLabel(o.lockAfterMin)}` : ''] : undefined,
  };
  return { model, commands };
}
