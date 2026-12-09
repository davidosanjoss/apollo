// Aviso de sites perigosos: golpe (phishing) e vírus, pelas listas (aqui, listas de teste).
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Apollo, startSite, tempProfile, waitFor, type TestSite } from './harness';

let site: TestSite;
let app: Apollo;
let profile: ReturnType<typeof tempProfile>;

beforeAll(async () => {
  site = await startSite();
  profile = tempProfile();
  const phishing = path.join(profile.dir, 'phishing.txt');
  const malware = path.join(profile.dir, 'malware.txt');
  fs.writeFileSync(phishing, '! teste\n||127.0.0.1/page?title=Golpe^$all\n');
  fs.writeFileSync(malware, '! teste\n||127.0.0.1/page?title=Virus^$all\n');
  app = await Apollo.launch(profile.dir, { APOLLO_TEST_SAFE_BROWSING: JSON.stringify({ phishing, malware }) });
});
afterAll(async () => {
  await app?.quit();
  await site?.close();
  profile?.cleanup();
});

const errorPage = async () => {
  const p = await app.page('apollo://error/');
  const r = await waitFor(() => p.eval<{ h1: string; cont: boolean } | null>(`document.body.classList.contains('danger') ? { h1: document.querySelector('h1').textContent, cont: !document.getElementById('continue').hidden } : null`), 'aviso');
  return { p, ...r };
};

describe('sites perigosos', () => {
  it('site normal abre normalmente', async () => {
    await app.send({ type: 'tab:navigate', url: `${site.url}/page?title=Normal` });
    await app.until((s) => app.activeTab(s).title === 'Normal', 'página normal');
  });

  it('site de golpe: aviso no lugar da página, com o endereço na barra; "continuar" abre o site', async () => {
    const url = `${site.url}/page?title=Golpe`;
    await app.send({ type: 'tab:navigate', url });
    await app.until((s) => app.activeTab(s).title === 'Site de golpe' && app.activeTab(s).url === url, 'aviso de golpe');
    const { p, h1, cont } = await errorPage();
    expect(h1).toBe('Este site pode ser um golpe');
    expect(cont).toBe(true);
    await p.eval(`document.getElementById('continue').click(); true`);
    p.close();
    await app.until((s) => app.activeTab(s).title === 'Golpe', 'continuou para o site');
  });

  // Regressão: "voltar" caía na navegação cancelada que ficou no histórico e abria o site perigoso.
  it('site de vírus: aviso próprio; "voltar" volta para a página de antes', async () => {
    await app.send({ type: 'tab:new', url: `${site.url}/page?title=Antes` });
    await app.until((s) => app.activeTab(s).title === 'Antes', 'antes');
    await app.send({ type: 'tab:navigate', url: `${site.url}/page?title=Virus` });
    await app.until((s) => app.activeTab(s).title === 'Site perigoso', 'aviso de vírus');
    const { p, h1 } = await errorPage();
    expect(h1).toBe('Este site pode ter vírus');
    await p.eval(`document.getElementById('retry').click(); true`);
    p.close();
    await app.until((s) => app.activeTab(s).title === 'Antes', 'voltou');
  });

  it('desligado em Configurações → Módulos: abre sem aviso', async () => {
    await app.send({ type: 'module:set', moduleId: 'safeBrowsing', enabled: false });
    await app.send({ type: 'tab:navigate', url: `${site.url}/page?title=Virus` });
    await app.until((s) => app.activeTab(s).title === 'Virus', 'abriu sem aviso');
    await app.send({ type: 'module:set', moduleId: 'safeBrowsing', enabled: true });
  });
});
