// "Ler depois" com cópia offline: salva ao guardar, abre a cópia sem internet, configurável.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Apollo, startSite, tempProfile, waitFor, type Cdp, type TestSite } from './harness';

let site: TestSite;
let app: Apollo;
let profile: ReturnType<typeof tempProfile>;
let main: Cdp;
let siteUrl = '';

beforeAll(async () => {
  site = await startSite();
  siteUrl = site.url;
  profile = tempProfile();
  app = await Apollo.launch(profile.dir, { APOLLO_TEST_HOOKS: '1' });
  main = await app.main();
});
afterAll(async () => {
  await app?.quit();
  await site?.close().catch(() => {});
  profile?.cleanup();
});

const ui = <T>(expr: string) => app.ui.eval<T>(expr);
const copiesDir = () => path.join(profile.dir, 'reading-offline');
async function go(p: string, title: string) {
  await app.send({ type: 'tab:navigate', url: `${siteUrl}${p}` });
  await app.until((s) => app.activeTab(s).title === title && !app.activeTab(s).loading, title);
}

describe('ler depois offline', () => {
  it('guardar a página aberta já salva a cópia (por padrão)', async () => {
    let s = await app.state();
    expect(s.settings.readingOffline.on).toBe(true);
    await go('/page?title=Artigo', 'Artigo');
    await app.ui.mouseClick('#reading-btn');
    s = await app.until((x) => x.readingList[0]?.offlineAt != null, 'cópia salva');
    const file = path.join(copiesDir(), `${s.readingList[0].id}.mhtml`);
    expect(fs.readFileSync(file, 'utf8')).toContain('ok');
    expect(s.settings.readingOffline.mb).toBeGreaterThanOrEqual(0);
  });

  it('link pelo botão direito: carrega escondido e salva também', async () => {
    await go('/ctx', 'Contexto');
    const page = await app.page(`${siteUrl}/ctx`);
    await main.eval(`globalThis.__apolloTest.browser.lastPageMenu = null; true`);
    await page.mouseClick('#link', 'right');
    await waitFor(() => main.eval<boolean>(`Boolean(globalThis.__apolloTest.browser.lastPageMenu)`), 'menu');
    await main.eval(`globalThis.__apolloTest.browser.lastPageMenu.run('Ler depois')`);
    page.close();
    const s = await app.until((x) => x.readingList.find((i) => i.title === 'Ir ao destino')?.offlineAt != null, 'cópia do link');
    expect(s.tabs.some((t) => t.title === 'Destino')).toBe(false); // nenhuma aba aberta para isso
  });

  it('sem conexão, a página da lista abre pela cópia (com aviso) e o endereço continua o do site', async () => {
    await site.close();
    await app.send({ type: 'tab:navigate', url: `${siteUrl}/page?title=Artigo` });
    const s = await app.until((x) => x.offlineCopy !== null && !app.activeTab(x).loading, 'cópia aberta');
    expect(app.activeTab(s).url).toBe(`${siteUrl}/page?title=Artigo`);
    expect(app.activeTab(s).title).toBe('Artigo');
    await waitFor(() => ui<boolean>(`!document.getElementById('offline-bar').hidden`), 'aviso offline');
    expect(await ui<string>(`document.getElementById('offline-text').textContent`)).toMatch(/cópia offline/);

    // Regressão: a cópia (file://…mhtml) não pode entrar no histórico salvo da aba.
    const entries = await main.eval<string[]>(`(() => { const b = globalThis.__apolloTest.browser; b.flushHistory();
      return b.store.getTab(b.activeTab().id).history.entries.map((e) => e.url); })()`);
    expect(entries.some((u) => u.startsWith('file:'))).toBe(false);

    // Site fora do ar e página fora da lista: erro comum, sem aviso de cópia.
    await app.send({ type: 'tab:navigate', url: `${siteUrl}/page?title=Outra` });
    await app.until((x) => app.activeTab(x).title === 'Erro ao carregar' && x.offlineCopy === null, 'página de erro');
    await waitFor(() => ui<boolean>(`document.getElementById('offline-bar').hidden`), 'sem aviso');
  });

  it('"Abrir a cópia salva" pela lista abre numa aba nova sem tentar o site', async () => {
    const before = (await app.state()).tabs.length;
    await app.ui.mouseClick('#reading-list-btn');
    await waitFor(() => ui<number>(`document.querySelectorAll('#reading-list li.item .copy').length`).then((n) => n === 2), 'botões de cópia');
    await app.ui.eval(`[...document.querySelectorAll('#reading-list li.item')].find((li) => li.textContent.includes('Ir ao destino')).querySelector('.copy').click(); true`);
    const s = await app.until((x) => x.tabs.length === before + 1 && x.offlineCopy !== null && !app.activeTab(x).loading, 'cópia na aba nova');
    expect(app.activeTab(s).url).toBe(`${siteUrl}/page?title=Destino`);
    expect(s.readingList.find((i) => i.title === 'Ir ao destino')?.readAt).not.toBeNull();
  });

  it('configuração desligada: novos itens sem cópia; "Apagar as cópias" limpa tudo; tirar da lista apaga o arquivo', async () => {
    await app.send({ type: 'settings:reading-offline', on: false });
    await app.until((x) => !x.settings.readingOffline.on, 'desligado');

    const id = (await app.state()).readingList.find((i) => i.title === 'Artigo')!.id;
    await app.send({ type: 'reading:remove', itemId: id });
    await app.until((x) => !x.readingList.some((i) => i.id === id), 'tirado');
    expect(fs.existsSync(path.join(copiesDir(), `${id}.mhtml`))).toBe(false);

    await app.send({ type: 'reading:delete-offline' });
    const s = await app.until((x) => x.settings.readingOffline.mb === 0 && x.readingList.every((i) => i.offlineAt === null), 'apagadas');
    expect(s.readingList).toHaveLength(1);
    expect(fs.existsSync(copiesDir())).toBe(false);
  });
});
