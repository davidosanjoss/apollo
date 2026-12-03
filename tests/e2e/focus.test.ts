// Modo foco: bloqueia os sites da lista (inclusive abas já abertas), libera por 5 min, desliga;
// horário e workspaces.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Apollo, startSite, tempProfile, waitFor, type Cdp, type TestSite } from './harness';

let site: TestSite;
let app: Apollo;
let profile: ReturnType<typeof tempProfile>;
let main: Cdp;

beforeAll(async () => {
  site = await startSite();
  profile = tempProfile();
  app = await Apollo.launch(profile.dir, { APOLLO_TEST_HOOKS: '1' });
  main = await app.main();
});
afterAll(async () => {
  await app?.quit();
  await site?.close();
  profile?.cleanup();
});

const ui = <T>(expr: string) => app.ui.eval<T>(expr);
// 127.0.0.1 é o site "que distrai"; localhost é outro site (liberado).
const settings = (over: object = {}) => ({ type: 'settings:focus', settings: { sites: ['127.0.0.1'], schedule: null, workspaces: null, ...over } });
const hits = () => site.hits.filter((h) => h === '/page').length;

describe('modo foco', () => {
  it('ligar troca a aba aberta do site bloqueado pelo aviso (o endereço continua o do site)', async () => {
    await app.send(settings());
    await app.send({ type: 'tab:navigate', url: `${site.url}/page?title=Antes` });
    await app.until((s) => app.activeTab(s).title === 'Antes' && !app.activeTab(s).loading, 'aberta');
    // Regressão (instável no CI): a página do aviso nascia com o título "Erro ao carregar" e só
    // depois virava "Modo foco"; a aba mostrava o título errado por um instante.
    await main.eval(`(() => { const b = globalThis.__apolloTest.browser; const t = b.activeTab();
      globalThis.__titles = []; b.views.get(t.id).webContents.on('page-title-updated', (_e, title) => globalThis.__titles.push(title)); return true; })()`);
    await app.send({ type: 'focus:start', minutes: 25 });
    const s = await app.until((x) => x.focus.blockedSite === '127.0.0.1' && app.activeTab(x).title !== 'Antes' && !app.activeTab(x).loading, 'aviso');
    expect(await main.eval<string[]>(`globalThis.__titles`)).not.toContain('Erro ao carregar');
    expect(s.focus).toMatchObject({ active: true, reason: 'manual' });
    expect(s.focus.until).toBeGreaterThan(Date.now() + 24 * 60_000);
    expect(app.activeTab(s).url).toBe(`${site.url}/page?title=Antes`);
    expect(app.activeTab(s).title).toBe('Modo foco');
    await waitFor(() => ui<boolean>(`!document.getElementById('focus-bar').hidden`), 'barra');
    expect(await ui<string>(`document.getElementById('focus-text').textContent`)).toMatch(/127\.0\.0\.1 está bloqueado até \d\d:\d\d/);
    expect(await ui<boolean>(`document.getElementById('focus-btn').classList.contains('active')`)).toBe(true);
  });

  it('o site bloqueado nem chega a ser pedido; outro site abre normalmente', async () => {
    const before = hits();
    await app.send({ type: 'tab:navigate', url: `${site.url}/page?title=Bloqueada` });
    await app.until((x) => x.focus.blockedSite === '127.0.0.1' && app.activeTab(x).url.endsWith('Bloqueada'), 'bloqueada');
    expect(hits()).toBe(before);
    await app.send({ type: 'tab:navigate', url: `${site.thirdParty}/page?title=Liberada` });
    const s = await app.until((x) => app.activeTab(x).title === 'Liberada' && !app.activeTab(x).loading, 'outro site');
    expect(s.focus.blockedSite).toBeNull();
    await waitFor(() => ui<boolean>(`document.getElementById('focus-bar').hidden`), 'sem barra');
  });

  it('"Liberar por 5 minutos" abre o site', async () => {
    await app.send({ type: 'tab:navigate', url: `${site.url}/page?title=Precisa` });
    await app.until((x) => x.focus.blockedSite !== null, 'bloqueada');
    await app.ui.mouseClick('#focus-allow');
    const s = await app.until((x) => app.activeTab(x).title === 'Precisa' && !app.activeTab(x).loading, 'liberada');
    expect(s.focus).toMatchObject({ active: true, blockedSite: null });
  });

  it('desligar: o foco acaba', async () => {
    await app.send({ type: 'focus:stop' });
    const s = await app.until((x) => !x.focus.active, 'desligado');
    expect(s.focus.until).toBeNull();
  });

  it('só nos workspaces escolhidos', async () => {
    await app.send(settings({ workspaces: ['outro-workspace'] }));
    await app.send({ type: 'focus:start', minutes: null });
    await app.until((x) => x.focus.active && x.focus.until === null, 'ligado até desligar');
    await app.send({ type: 'tab:navigate', url: `${site.url}/page?title=Livre` });
    const s = await app.until((x) => app.activeTab(x).title === 'Livre' && !app.activeTab(x).loading, 'abriu (workspace fora do foco)');
    expect(s.focus.blockedSite).toBeNull();
    await app.send({ type: 'focus:stop' });
    await app.until((x) => !x.focus.active, 'desligado');
  });

  it('pelo horário; desligar vale até o fim da faixa', async () => {
    await app.send(settings({ schedule: { days: [0, 1, 2, 3, 4, 5, 6], start: '00:00', end: '23:59' } }));
    let s = await app.until((x) => x.focus.active, 'ligado pelo horário', 30_000);
    expect(s.focus.reason).toBe('schedule');
    expect(s.settings.focus.schedule).toEqual({ days: [0, 1, 2, 3, 4, 5, 6], start: '00:00', end: '23:59' });
    await app.send({ type: 'focus:stop' });
    s = await app.until((x) => !x.focus.active, 'desligado até o fim do horário');
    expect(s.settings.focus.schedule).not.toBeNull(); // o horário continua configurado
  });

  it('configurações: lista limpa (endereço colado vira domínio) e salva pelo formulário', async () => {
    await app.ui.eval(`document.getElementById('settings-btn').click(); true`);
    await app.ui.eval(`document.querySelector('#settings-nav button[data-section=focus]').click(); true`);
    await waitFor(() => ui<boolean>(`!document.querySelector('.settings-section[data-section="focus"]').hidden`), 'seção');
    await ui(`(() => { document.getElementById('focus-sites').value = 'https://www.YouTube.com/watch?v=1\\nreddit.com\\nlixo'; 
      document.getElementById('focus-schedule-on').checked = false; document.getElementById('focus-save').click(); return true; })()`);
    const s = await app.until((x) => x.settings.focus.sites.join() === 'youtube.com,reddit.com', 'salvo');
    expect(s.settings.focus.schedule).toBeNull();
    await waitFor(() => ui<string>(`document.getElementById('focus-sites').value`).then((v) => v === 'youtube.com\nreddit.com'), 'lista limpa no formulário');
    await app.ui.eval(`document.getElementById('settings-close').click(); true`);
  });
});
