// Notas por site: painel ao lado da página, salva sozinho, uma nota por site e workspace.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Apollo, startSite, tempProfile, waitFor, type TestSite } from './harness';

let site: TestSite;
let app: Apollo;
let profile: ReturnType<typeof tempProfile>;

beforeAll(async () => {
  site = await startSite();
  profile = tempProfile();
  app = await Apollo.launch(profile.dir, { APOLLO_TEST_HOOKS: '1' });
});
afterAll(async () => {
  await app?.quit();
  await site?.close();
  profile?.cleanup();
});

const ui = <T>(expr: string) => app.ui.eval<T>(expr);
async function go(url: string, title: string) {
  await app.send({ type: 'tab:navigate', url });
  await app.until((s) => app.activeTab(s).title === title && !app.activeTab(s).loading, title);
}
async function type(text: string) {
  await ui(`(() => { const t = document.getElementById('notes-text'); t.focus(); t.value = ${JSON.stringify(text)};
    t.dispatchEvent(new Event('input')); return true; })()`);
}

describe('notas por site', () => {
  it('abre pelo botão da barra direita, ao lado da página', async () => {
    await go(`${site.url}/page?title=Um`, 'Um');
    await app.ui.mouseClick('#notes-btn');
    const s = await app.until((x) => x.notes.open, 'notas abertas');
    expect(s.notes.site).toBe('127.0.0.1');
    expect(await ui<boolean>(`!document.getElementById('panel-area').hidden && !document.getElementById('notes-pane').hidden`)).toBe(true);
    // A página continua visível (não é janela por cima).
    expect(await ui<number>(`document.querySelectorAll('dialog[open]').length`)).toBe(0);
  });

  it('digitar salva sozinho; vale para outra página do mesmo site', async () => {
    await type('Senha do wifi na recepção');
    let s = await app.until((x) => x.notes.note?.text === 'Senha do wifi na recepção', 'salva');
    expect(s.notes.hasNote).toBe(true);
    expect(await ui<boolean>(`!document.querySelector('#notes-btn .dot').hidden`)).toBe(true);
    await ui(`document.getElementById('notes-text').blur(); true`);
    await go(`${site.url}/page?title=Dois`, 'Dois');
    s = await app.state();
    expect(s.notes.note?.text).toBe('Senha do wifi na recepção');
    expect(await ui<string>(`document.getElementById('notes-text').value`)).toBe('Senha do wifi na recepção');
  });

  it('outro site: nota em branco, e a anterior aparece em "outras notas"', async () => {
    await go(site.thirdParty + '/page?title=Outro', 'Outro');
    const s = await app.until((x) => x.notes.site === 'localhost', 'outro site');
    expect(s.notes.note).toBeNull();
    expect(s.notes.others.map((o) => o.site)).toEqual(['127.0.0.1']);
    expect(await ui<string>(`document.getElementById('notes-text').value`)).toBe('');
    await waitFor(() => ui<string>(`document.getElementById('notes-others').textContent`).then((t) => t.includes('Senha do wifi')), 'lista');
  });

  it('texto digitado e troca de site antes de salvar vai para o site certo', async () => {
    await type('anotação do localhost');
    // Troca de site logo em seguida (antes dos 400 ms do salvamento automático).
    await app.send({ type: 'tab:navigate', url: `${site.url}/page?title=Tres` });
    await app.until((x) => x.notes.site === '127.0.0.1' && !app.activeTab(x).loading, 'voltou ao 127.0.0.1');
    await new Promise((r) => setTimeout(r, 600));
    const main = await app.main();
    const notes = await main.eval<{ site: string; text: string }[]>(`(() => { const b = globalThis.__apolloTest.browser;
      return b.store.listNotes(b.activeWorkspaceId).map((n) => ({ site: n.site, text: n.text })); })()`);
    expect(notes.find((n) => n.site === 'localhost')?.text).toBe('anotação do localhost');
    expect(notes.find((n) => n.site === '127.0.0.1')?.text).toBe('Senha do wifi na recepção');
  });

  it('apagar o texto apaga a nota; abrir o painel de IA fecha as notas', async () => {
    await type('');
    await app.until((x) => !x.notes.hasNote, 'apagada');
    await app.send({ type: 'ai:toggle' });
    const s = await app.until((x) => x.ai.open, 'IA');
    expect(s.notes.open).toBe(false);
    await app.send({ type: 'notes:toggle' });
    const t = await app.until((x) => x.notes.open, 'notas de novo');
    expect(t.ai.open).toBe(false);
  });
});
