// Ícone do workspace na barra lateral (pedido do usuário): em vez da primeira letra.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Apollo, tempProfile, waitFor } from './harness';

let app: Apollo;
let profile: ReturnType<typeof tempProfile>;

beforeAll(async () => {
  profile = tempProfile();
  app = await Apollo.launch(profile.dir);
});
afterAll(async () => {
  await app?.quit();
  profile?.cleanup();
});

const ui = <T>(js: string) => app.ui.eval<T>(js);
const buttons = () => ui<string[]>(`[...document.querySelectorAll('#workspace-list .ws-btn .mark')].map((b) => b.textContent)`);

describe('ícone do workspace', () => {
  it('novo workspace com ícone escolhido na grade', async () => {
    await app.ui.mouseClick('#add-workspace');
    await waitFor(() => ui<boolean>(`document.getElementById('ws-dialog').open`), 'diálogo');
    await ui(`document.getElementById('ws-name').value = 'Faculdade'; true`);
    await app.ui.mouseClick('#ws-icon-grid button[title="🎓"]');
    expect(await ui<boolean>(`document.querySelector('#ws-icon-grid button[title="🎓"]').classList.contains('selected')`)).toBe(true);
    await ui(`document.getElementById('ws-form').requestSubmit(); true`);
    const s = await app.until((x) => x.workspaces.length === 2, 'criado');
    expect(s.workspaces.find((w) => w.name === 'Faculdade')!.icon).toBe('🎓');
    await waitFor(async () => (await buttons()).join() === 'P,🎓', 'barra lateral com o ícone');
  });

  it('emoji colado (só o primeiro vale) e "Sem ícone" volta para a letra', async () => {
    const fac = (await app.state()).workspaces.find((w) => w.name === 'Faculdade')!;
    await app.send({ type: 'workspace:update', workspaceId: fac.id, name: fac.name, color: fac.color, home: '', icon: '📚' });
    await waitFor(async () => (await buttons())[1] === '📚', 'trocou');
    await app.send({ type: 'workspace:update', workspaceId: fac.id, name: fac.name, color: fac.color, home: '', icon: null });
    await waitFor(async () => (await buttons())[1] === 'F', 'voltou para a letra');
    // Ícone inválido é recusado pelo processo principal (nada muda).
    await app.send({ type: 'workspace:update', workspaceId: fac.id, name: fac.name, color: fac.color, home: '', icon: '<img>' });
    await new Promise((r) => setTimeout(r, 300));
    expect((await buttons())[1]).toBe('F');
  });
});

describe('janela de editar o workspace', () => {
  it('botão direito abre "Editar"; privacidade com Padrão/Bloquear/Permitir lado a lado (clique real)', async () => {
    await app.ui.eval(`document.querySelector('#workspace-list button').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); true`);
    await waitFor(() => ui<boolean>(`document.getElementById('ws-dialog').open`), 'diálogo');
    expect(await ui<string>(`document.getElementById('ws-dialog-title').textContent`)).toBe('Editar workspace');
    expect(await ui<string>(`document.getElementById('ws-save').textContent`)).toBe('Salvar');
    expect(await ui<boolean>(`document.getElementById('ws-privacy').hidden`)).toBe(false);
    const ws = (await app.state()).workspaces[0].id; // o primeiro da barra lateral (o que abriu)
    const first = '#ws-privacy .set-row:first-child .seg';
    expect(await ui<string>(`document.querySelector('${first} button.on').textContent`)).toBe('Padrão');
    await app.ui.mouseClick(`${first} button[data-value="0"]`);
    await app.until((s) => s.workspaces.find((w) => w.id === ws)!.privacy.ads === false, 'permitir anúncios neste workspace');
    expect(await ui<string>(`document.querySelector('${first} button.on').textContent`)).toBe('Permitir');
    await app.ui.mouseClick(`${first} button[data-value=""]`);
    await app.until((s) => s.workspaces.find((w) => w.id === ws)!.privacy.ads === null, 'de volta ao padrão');
    await ui(`document.getElementById('ws-dialog').close(); true`);
  });

  it('novo workspace: "Criar", sem privacidade nem proxy (vêm do geral)', async () => {
    await app.ui.mouseClick('#add-workspace');
    await waitFor(() => ui<boolean>(`document.getElementById('ws-dialog').open`), 'diálogo');
    expect(await ui<string>(`document.getElementById('ws-save').textContent`)).toBe('Criar');
    // Criar e editar do mesmo tamanho (a de editar tem mais opções e rola por dentro).
    const size = () => ui<string>(`(() => { const r = document.getElementById('ws-dialog').getBoundingClientRect(); return r.width + 'x' + r.height; })()`);
    const novo = await size();
    await ui(`document.getElementById('ws-dialog').close(); true`);
    await app.ui.eval(`document.querySelector('#workspace-list button').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); true`);
    await waitFor(() => ui<boolean>(`document.getElementById('ws-dialog').open`), 'editar');
    expect(await size()).toBe(novo);
    await ui(`document.getElementById('ws-dialog').close(); true`);
    await app.ui.mouseClick('#add-workspace');
    await waitFor(() => ui<boolean>(`document.getElementById('ws-dialog').open`), 'novo de novo');
    expect(await ui<boolean[]>(`['ws-privacy', 'ws-privacy-title', 'ws-proxy', 'ws-proxy-title', 'ws-temporary-row'].map((id) => document.getElementById(id).hidden)`))
      .toEqual([true, true, true, true, false]);
    await ui(`document.getElementById('ws-dialog').close(); true`);
  });
});
