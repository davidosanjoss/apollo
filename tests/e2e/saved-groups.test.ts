// Grupos salvos no workspace: fechar o grupo guarda as abas na barra lateral; um clique reabre todas.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { UiState } from '../../src/shared/types';
import { Apollo, startSite, tempProfile, waitFor, type TestSite } from './harness';

let site: TestSite;
let app: Apollo;
let profile: ReturnType<typeof tempProfile>;

beforeAll(async () => {
  site = await startSite();
  profile = tempProfile();
  app = await Apollo.launch(profile.dir);
});
afterAll(async () => {
  await app?.quit();
  await site?.close();
  profile?.cleanup();
});

const byTitle = (s: UiState, title: string) => s.tabs.find((t) => t.title === title)!;
const sidebar = () => app.ui.eval<{ hidden: boolean; items: string[] }>(`({
  hidden: document.getElementById('saved-groups').hidden,
  items: [...document.querySelectorAll('#saved-group-items .sg')].map((b) => b.querySelector('.label').textContent + ' ' + b.querySelector('.count').textContent),
})`);

async function open(title: string, newTab: boolean) {
  if (newTab) await app.send({ type: 'tab:new' });
  await app.send({ type: 'tab:navigate', url: `${site.url}/page?title=${title}` });
  return app.until((s) => app.activeTab(s).title === title && !app.activeTab(s).loading, `aba ${title}`);
}

describe('grupos salvos no workspace', () => {
  it('salvar pelo diálogo do grupo: aparece na barra lateral como aberto', async () => {
    await open('Moodle', false);
    let s = await open('Lista', true);
    expect((await sidebar()).hidden).toBe(true);
    await app.send({ type: 'group:create', tabId: byTitle(s, 'Moodle').id });
    s = await app.until((x) => x.groups.length === 1, 'grupo criado');
    const g = s.groups[0];
    await app.send({ type: 'group:add', tabId: byTitle(s, 'Lista').id, groupId: g.id });
    await waitFor(() => app.ui.eval<boolean>(`document.getElementById('group-dialog').open`), 'diálogo do grupo');
    await app.ui.eval(`document.getElementById('group-name').value = 'Faculdade'; true`);
    await app.ui.mouseClick('#group-saved'); // clique de verdade no interruptor
    await app.ui.eval(`document.getElementById('group-form').requestSubmit(); true`);
    s = await app.until((x) => x.groups[0]?.saved === true && x.savedGroups.length === 1 && x.savedGroups[0].name === 'Faculdade', 'grupo salvo');
    expect(s.savedGroups[0]).toMatchObject({ count: 2, open: true });
    await waitFor(async () => JSON.stringify((await sidebar()).items) === JSON.stringify(['Faculdade aberto']), 'na barra lateral');
  });

  it('fechar o grupo guarda as abas; o clique na barra lateral reabre todas no grupo', async () => {
    let s = await app.state();
    await app.send({ type: 'tab:new' });
    await app.send({ type: 'group:close', groupId: s.groups[0].id });
    s = await app.until((x) => x.groups.length === 0 && x.savedGroups[0]?.open === false, 'grupo fechado');
    expect(s.tabs.some((t) => t.title === 'Moodle' || t.title === 'Lista')).toBe(false);
    expect(s.savedGroups[0]).toMatchObject({ name: 'Faculdade', count: 2 });
    await waitFor(async () => JSON.stringify((await sidebar()).items) === JSON.stringify(['Faculdade 2']), 'fechado na barra lateral');

    await app.ui.mouseClick('#saved-group-items .sg');
    s = await app.until((x) => x.groups.length === 1 && x.tabs.filter((t) => t.groupId === x.groups[0].id).length === 2, 'reaberto');
    const group = s.groups[0];
    expect(group).toMatchObject({ name: 'Faculdade', saved: true });
    expect(s.tabs.filter((t) => t.groupId === group.id).map((t) => new URL(t.url).searchParams.get('title'))).toEqual(['Moodle', 'Lista']);
    expect(s.savedGroups[0].open).toBe(true);
    await app.until((x) => app.activeTab(x).title === 'Moodle', 'primeira aba do grupo ativa');
  });

  it('clicar no grupo salvo já aberto só leva até ele (não duplica)', async () => {
    let s = await app.state();
    const n = s.tabs.length;
    await app.send({ type: 'tab:new' });
    await app.until((x) => x.tabs.length === n + 1, 'aba nova');
    await app.ui.mouseClick('#saved-group-items .sg');
    s = await app.until((x) => app.activeTab(x).title === 'Moodle', 'foi para o grupo');
    expect(s.tabs.length).toBe(n + 1);
  });

  it('fechar uma aba do grupo tira ela do salvo', async () => {
    let s = await app.state();
    await app.send({ type: 'tab:close', tabId: byTitle(s, 'Lista').id });
    s = await app.until((x) => x.savedGroups[0]?.count === 1, 'salvo com uma aba');
    expect(s.savedGroups[0].open).toBe(true);
  });

  it('esquecer tira da barra lateral e o grupo aberto deixa de ser salvo', async () => {
    await app.send({ type: 'saved-group:forget', savedId: (await app.state()).savedGroups[0].id });
    const s = await app.until((x) => x.savedGroups.length === 0, 'esquecido');
    expect(s.groups[0].saved).toBe(false);
    await waitFor(async () => (await sidebar()).hidden, 'seção escondida');
  });
});
