// Janelas da chave (Bitwarden), do escudo (proteção) e da engrenagem (permissões): fecham ao clicar
// fora, em qualquer lugar, e o mesmo botão abre e fecha.
// Regressão: elas só fechavam ao perder o foco do teclado; quando o foco nem chegava nelas (ou
// voltava para elas logo depois de uma ação), ficavam abertas mesmo clicando fora ou em outro botão.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Apollo, sleep, startSite, tempProfile, waitFor, type Cdp, type TestSite } from './harness';

let site: TestSite;
let app: Apollo;
let profile: ReturnType<typeof tempProfile>;
let page: Cdp;
let siteSheet: Cdp;

beforeAll(async () => {
  site = await startSite();
  profile = tempProfile();
  app = await Apollo.launch(profile.dir);
  await app.send({ type: 'tab:navigate', url: `${site.url}/blocktest?title=F1` });
  await app.until((s) => app.activeTab(s).title === 'F1' && !app.activeTab(s).loading, 'página');
  page = await app.page(`${site.url}/blocktest`);
});
afterAll(async () => {
  page?.close();
  await app?.quit();
  await site?.close();
  profile?.cleanup();
});

/** Título da folha aberta ('' = fechada). */
const title = (sh: Cdp) => sh.eval<string>(`document.querySelector('header strong')?.textContent ?? ''`);
/** Clique de verdade na página do site (o mouse aperta e solta nela). */
const clickPage = async () => {
  for (const type of ['mousePressed', 'mouseReleased']) await page.call('Input.dispatchMouseEvent', { type, x: 200, y: 300, button: 'left', clickCount: 1 });
};
const open = async (btn: string, want: string) => {
  await app.ui.mouseClick(btn);
  siteSheet ??= await app.page('apollo://sheet/index.html?site');
  await waitFor(async () => (await title(siteSheet)) === want, `janela "${want}"`);
};

describe('janelas por cima da página fecham ao clicar fora', () => {
  it('clicar na página fecha a do escudo e a das permissões', async () => {
    await open('#shield-btn', 'Proteção');
    await clickPage();
    await waitFor(async () => (await title(siteSheet)) === '', 'fechou (escudo)');
    await open('#site-btn', 'Permissões do site');
    await clickPage();
    await waitFor(async () => (await title(siteSheet)) === '', 'fechou (permissões)');
  });

  it('o mesmo botão fecha; o botão da outra troca de janela', async () => {
    await open('#shield-btn', 'Proteção');
    await app.ui.mouseClick('#site-btn');
    await waitFor(async () => (await title(siteSheet)) === 'Permissões do site', 'trocou para permissões');
    await app.ui.mouseClick('#site-btn');
    await waitFor(async () => (await title(siteSheet)) === '', 'fechou pelo próprio botão');
    await sleep(800);
    expect(await title(siteSheet)).toBe(''); // e não reabriu
  });

  it('depois de virar um interruptor, um clique fora basta', async () => {
    await open('#shield-btn', 'Proteção');
    await siteSheet.mouseClick('.row[data-key="ads"] input.switch');
    await waitFor(() => siteSheet.eval<boolean>(`document.querySelector('.row[data-key="ads"] input.switch')?.checked === false`), 'interruptor');
    await app.until((s) => !app.activeTab(s).loading, 'recarregou');
    await clickPage();
    await waitFor(async () => (await title(siteSheet)) === '', 'fechou com um clique');
  });

  it('a da chave (Bitwarden) também', async () => {
    // Sem Bitwarden conectado o botão da chave fica escondido: abre pelo mesmo comando dele.
    await app.send({ type: 'vault:menu', x: 600, y: 40 });
    const vault = await app.page('apollo://sheet/index.html?vault');
    await waitFor(async () => (await title(vault)) !== '', 'janela da chave');
    await clickPage();
    await waitFor(async () => (await title(vault)) === '', 'fechou (chave)');
  });
});
