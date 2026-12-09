// Congelar abas paradas: o JavaScript da aba em segundo plano para e volta, sem recarregar.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Apollo, startSite, tempProfile, waitFor, type TestSite } from './harness';

let site: TestSite;
let app: Apollo;
let profile: ReturnType<typeof tempProfile>;

beforeAll(async () => {
  site = await startSite();
  profile = tempProfile();
  // Minuto de 40 ms: 5 min fora da tela = 200 ms. A hibernação fica desligada (senão a aba
  // seria tirada da memória antes de dar para ver o congelamento).
  app = await Apollo.launch(profile.dir, { APOLLO_TEST_HOOKS: '1', APOLLO_TEST_MINUTE_MS: '40', APOLLO_TEST_HIBERNATION_TICK_MS: '100' });
  await app.send({ type: 'module:set', moduleId: 'hibernation', enabled: false });
});
afterAll(async () => { await app?.quit(); profile?.cleanup(); await site?.close(); });

const frozen = async (tabId: string) => (await app.main()).eval<boolean>(`globalThis.__apolloTest.browser.frozen.has(${JSON.stringify(tabId)})`);

async function openTab(title: string, first = false): Promise<string> {
  if (!first) await app.send({ type: 'tab:new' });
  await app.send({ type: 'tab:navigate', url: `${site.url}/page?title=${title}` });
  const s = await app.until((x) => app.activeTab(x).title === title && !app.activeTab(x).loading, `abrir ${title}`);
  return s.activeTabId!;
}

describe('congelar abas paradas', () => {
  it('a aba fora da tela congela e volta ao clicar, sem recarregar', async () => {
    const a = await openTab('Congela', true);
    const page = await app.page(`${site.url}/page?title=Congela`);
    await page.eval(`window.__ev = []; window.__loads = (window.__loads ?? 0) + 1;
      document.addEventListener('freeze', () => __ev.push('freeze'));
      document.addEventListener('resume', () => __ev.push('resume')); true`);
    await openTab('Outra');

    await waitFor(() => frozen(a), 'aba congelada');
    await app.send({ type: 'tab:activate', tabId: a });
    await waitFor(async () => !(await frozen(a)), 'aba descongelada');
    // A mesma página (sem recarregar) recebeu os dois eventos do ciclo de vida.
    await waitFor(() => page.eval<boolean>(`__ev.join() === 'freeze,resume'`), 'eventos freeze e resume');
    expect(await page.eval<number>('window.__loads')).toBe(1);
  });

  it('aba marcada como sempre ativa não congela; desligar o módulo descongela', async () => {
    const keep = await openTab('Ativa');
    await app.send({ type: 'tab:keep-awake', tabId: keep, keepAwake: true });
    const b = await openTab('Parada');
    await openTab('Na tela');
    await waitFor(() => frozen(b), 'aba parada congelada');
    expect(await frozen(keep)).toBe(false);

    await app.send({ type: 'module:set', moduleId: 'freezing', enabled: false });
    await waitFor(async () => !(await frozen(b)), 'módulo desligado descongela');
  });
});
