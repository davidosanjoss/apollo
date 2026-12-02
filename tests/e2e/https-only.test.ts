// Só conexões seguras: http:// vira https://; site sem HTTPS mostra o aviso com "continuar".
// "semhttps.com.br" aponta para o servidor de teste, que só fala http: a versão segura falha.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Apollo, startSite, tempProfile, waitFor, type TestSite } from './harness';

let site: TestSite;
let app: Apollo;
let profile: ReturnType<typeof tempProfile>;
let port: string;

beforeAll(async () => {
  site = await startSite();
  port = new URL(site.url).port;
  profile = tempProfile();
  app = await Apollo.launch(profile.dir, { APOLLO_TEST_HTTPS_ANY_PORT: '1' },
    ['--host-resolver-rules=MAP semhttps.com.br 127.0.0.1, MAP liberado.com.br 127.0.0.1']);
});
afterAll(async () => {
  await app?.quit();
  await site?.close();
  profile?.cleanup();
});

const http = (host: string, title: string) => `http://${host}:${port}/page?title=${title}`;

describe('só HTTPS', () => {
  it('site sem HTTPS: aviso no lugar da página; "continuar" abre a versão http só nesta aba', async () => {
    await app.send({ type: 'tab:navigate', url: http('semhttps.com.br', 'Velho') });
    const s = await app.until((x) => app.activeTab(x).title === 'Site sem conexão segura' && !app.activeTab(x).loading, 'aviso');
    expect(app.activeTab(s).url).toBe(http('semhttps.com.br', 'Velho')); // a barra mostra o endereço pedido
    const page = await app.page('apollo://error');
    expect(await page.eval<string>(`document.querySelector('h1').textContent`)).toBe('Este site não oferece conexão segura');
    expect(site.hits.filter((h) => h === '/page')).toHaveLength(0); // nada foi por http sem pedir
    await page.eval(`document.getElementById('continue').click(); true`);
    page.close();
    await app.until((x) => app.activeTab(x).title === 'Velho' && !app.activeTab(x).loading, 'página http');
    // Liberado nesta aba: outra página do mesmo site abre direto.
    await app.send({ type: 'tab:navigate', url: http('semhttps.com.br', 'Outra') });
    await app.until((x) => app.activeTab(x).title === 'Outra' && !app.activeTab(x).loading, 'outra página http');
  });

  it('desligado para o site: http abre direto, sem aviso', async () => {
    await app.send({ type: 'tab:create' });
    await app.send({ type: 'tab:navigate', url: http('liberado.com.br', 'Primeira') });
    await app.until((x) => app.activeTab(x).title === 'Site sem conexão segura' && !app.activeTab(x).loading, 'aviso');
    await app.send({ type: 'privacy:set', scope: 'site', feature: 'httpsOnly', enabled: false });
    await app.send({ type: 'tab:navigate', url: http('liberado.com.br', 'Livre') });
    const s = await app.until((x) => app.activeTab(x).title === 'Livre' && !app.activeTab(x).loading, 'http direto');
    expect(s.sitePrivacy?.toggles.httpsOnly).toBe(false);
  });

  it('rede local (IP, localhost) nunca é trocada', async () => {
    await app.send({ type: 'tab:navigate', url: `${site.url}/page?title=Local` });
    await waitFor(async () => app.activeTab(await app.state()).title === 'Local', 'página local');
  });
});
