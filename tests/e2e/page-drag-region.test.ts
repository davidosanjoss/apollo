// Regressão (relatado no Windows): no Azure Portal e no Azure DevOps a barra de pesquisa não
// recebia o clique e o duplo clique minimizava a janela. O cabeçalho desses sites é marcado
// como "arrastar a janela" (app-region: drag, usado quando instalados como aplicativo); o
// Chromium ignora isso numa aba, mas no Electron a página da aba definia áreas de arrastar a
// janela inteira. Só a interface do Apollo pode definir onde se arrasta a janela.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Apollo, startSite, tempProfile, type Cdp, type TestSite } from './harness';

let site: TestSite;
let app: Apollo;
let profile: ReturnType<typeof tempProfile>;
let page: Cdp;

beforeAll(async () => {
  site = await startSite();
  profile = tempProfile();
  app = await Apollo.launch(profile.dir);
  await app.send({ type: 'tab:navigate', url: `${site.url}/pwa-header` });
  await app.until((s) => app.activeTab(s).title === 'Portal' && !app.activeTab(s).loading, 'página');
  page = await app.page(`${site.url}/pwa-header`);
});
afterAll(async () => {
  page?.close();
  await app?.quit();
  await site?.close();
  profile?.cleanup();
});

const region = (sel: string) => page.eval<string>(`(() => { const c = getComputedStyle(document.querySelector(${JSON.stringify(sel)}));
  return c.getPropertyValue('app-region') || c.webkitAppRegion; })()`);

describe('áreas de arrastar a janela', () => {
  it('a página da aba não define área de arrastar (nem com !important no CSS do site)', async () => {
    expect(await region('#topo')).toBe('no-drag');
    expect(await region('#busca')).toBe('no-drag');
  });

  it('nem marcando depois, por script', async () => {
    await page.eval(`(() => { const d = document.createElement('div'); d.id = 'novo';
      d.setAttribute('style', '-webkit-app-region: drag !important; app-region: drag !important; height: 20px');
      document.body.append(d); return true; })()`);
    expect(await region('#novo')).toBe('no-drag');
  });

  it('a interface do Apollo continua arrastando a janela', async () => {
    expect(await app.ui.eval<string>(`(() => { const c = getComputedStyle(document.getElementById('navbar'));
      return c.getPropertyValue('app-region') || c.webkitAppRegion; })()`)).toBe('drag');
  });
});
