// Folhas por cima da página: janela da chave (Bitwarden) e monitor de memória.
import { describe, expect, it } from 'vitest';
import { sheetBounds } from '../../src/main/sheet';
import { memorySheet } from '../../src/main/memory-sheet';
import { vaultMenu } from '../../src/main/vault/menu';
import { vaultSheet } from '../../src/main/vault/sheet';
import type { VaultLogin } from '../../src/main/vault/vault';
import type { MemoryReport } from '../../src/shared/types';

const login = (over: Partial<VaultLogin> = {}): VaultLogin =>
  ({ id: 'i1', name: 'Moodle', username: 'aluno', uris: [], hasTotp: false, organizationId: null, passkeys: [], ...over });
const base = { email: 'conta', lastSync: null, lockAfterMin: 15, others: [] as VaultLogin[], now: Date.now() };

describe('sheetBounds', () => {
  const win = { width: 1200, height: 800 };
  it('para baixo a partir do ponto, com a altura do conteúdo', () => {
    expect(sheetBounds({ x: 100, y: 50, width: 400, align: 'top', maxHeight: 700 }, 300, win)).toEqual({ x: 100, y: 50, width: 400, height: 300 });
  });
  it('para cima (canto inferior): termina no ponto; nunca passa da altura máxima nem sai da janela', () => {
    expect(sheetBounds({ x: 20, y: 780, width: 360, align: 'bottom', maxHeight: 500 }, 900, win)).toEqual({ x: 20, y: 280, width: 360, height: 500 });
    expect(sheetBounds({ x: 1100, y: 10, width: 400, align: 'top', maxHeight: 900 }, 100, win).x).toBe(800);
  });
});

describe('vaultSheet (janela da chave)', () => {
  it('login do site: linha com letra, usuário e "Preencher"; o resto no "⋯"', () => {
    const items = vaultMenu('unlocked', [login({ hasTotp: true })], 'moodle.ufmg.br');
    const { model, commands } = vaultSheet({ status: 'unlocked', items, ...base });
    const sec = model.sections.find((s) => s.title === 'Logins para moodle.ufmg.br')!;
    const row = sec.rows[0];
    expect(row).toMatchObject({ name: 'Moodle', sub: 'aluno', mark: { text: 'M' }, button: { label: 'Preencher', primary: true } });
    expect(commands.get(row.button!.key)).toEqual({ type: 'vault:fill', itemId: 'i1' });
    expect(row.more!.map((a) => a.label)).toEqual(['Copiar usuário', 'Copiar senha', 'Preencher código de verificação', 'Copiar código de verificação (TOTP)']);
    expect(model).toMatchObject({ title: 'Bitwarden', sub: 'conta · desbloqueado', badge: 'shield', search: 'Buscar no cofre' });
    expect(commands.get(model.head!.key)).toEqual({ type: 'vault:lock' });
    expect(model.footer![1]).toBe('Bloqueia após 15 min');
  });

  it('nada do menu da chave se perde: toda ação do menu tem uma key na janela', () => {
    const items = vaultMenu('unlocked', [login()], 'x.com', [{ id: 'p', label: 'eu' }]);
    const want: unknown[] = [];
    const walk = (list: typeof items) => { for (const i of list) { if (i.kind === 'action' && i.enabled) want.push(i.command); if (i.kind === 'submenu') walk(i.items); } };
    walk(items);
    const { commands } = vaultSheet({ status: 'unlocked', items, ...base });
    for (const c of want) expect([...commands.values()]).toContainEqual(c);
  });

  it('sem login para o site: o aviso vira uma linha de texto', () => {
    const { model } = vaultSheet({ status: 'unlocked', items: vaultMenu('unlocked', [], 'x.com'), ...base });
    expect(model.sections[0].rows[0]).toMatchObject({ name: 'Nenhum login salvo para x.com' });
    expect(model.sections[0].rows[0].open).toBeUndefined();
  });

  it('outros logins do cofre: só na busca, para copiar (preencher só no site certo)', () => {
    const other = login({ id: 'o1', name: 'Banco', username: 'eu' });
    const { model, commands } = vaultSheet({ status: 'unlocked', items: vaultMenu('unlocked', [], 'x.com'), ...base, others: [other] });
    const row = model.sections.at(-1)!.rows[0];
    expect(row).toMatchObject({ name: 'Banco', searchOnly: true, button: { label: 'Copiar senha' } });
    expect(commands.get(row.button!.key)).toEqual({ type: 'vault:copy', itemId: 'o1', what: 'password' });
  });

  it('bloqueado / desconectado: sem busca, sem rodapé, sem "Bloquear"', () => {
    for (const status of ['locked', 'disconnected'] as const) {
      const { model } = vaultSheet({ status, items: vaultMenu(status, [], 'x.com'), ...base });
      expect(model.search).toBeUndefined();
      expect(model.footer).toBeUndefined();
      expect(model.head).toBeUndefined();
    }
  });
});

describe('memorySheet (monitor de memória)', () => {
  const report: MemoryReport = {
    totalMb: 2300, otherMb: 610, limitMb: 4096,
    tabs: [
      { id: 'a', workspaceId: 'w', title: 'Moodle', favicon: null, mb: 412, home: false, visible: true, keepAwake: false, playing: false },
      { id: 'b', workspaceId: 'w', title: 'Lista', favicon: null, mb: null, home: false, visible: false, keepAwake: false, playing: false },
    ],
  };
  it('total, barra do limite e uma linha por aba (hibernar só o que dá)', () => {
    const { model, commands } = memorySheet(report, new Map([['w', '#2f6feb']]));
    expect(model.total).toEqual({ big: '2,2 GB', rest: 'no total · navegador e GPU: 610 MB', over: false, meter: 2300 / 4096 });
    const [a, b] = model.sections[0].rows;
    expect(a).toMatchObject({ name: 'Moodle', dot: '#2f6feb', tag: 'na tela', value: '412 MB', button: { enabled: false } });
    expect(b).toMatchObject({ value: 'hibernada', dim: true, button: { enabled: false } });
    expect(commands.get(a.open!)).toEqual({ type: 'tab:reveal', tabId: 'a' });
    expect(commands.get('select:2048')).toEqual({ type: 'settings:memory-limit', mb: 2048 });
    expect(commands.get(model.close!)).toEqual({ type: 'memory:toggle', open: false });
  });
  it('sem limite: sem barra', () => {
    expect(memorySheet({ ...report, limitMb: 0 }, new Map()).model.total!.meter).toBeNull();
  });
});
