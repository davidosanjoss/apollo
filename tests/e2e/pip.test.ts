// Vídeo flutuante (picture-in-picture): botão, botão direito, fechar pelo próprio vídeo,
// automático ao trocar de aba.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Apollo, startSite, tempProfile, waitFor, type Cdp, type TestSite } from './harness';

let site: TestSite;
let app: Apollo;
let profile: ReturnType<typeof tempProfile>;
let main: Cdp;
let page: Cdp;

beforeAll(async () => {
  site = await startSite();
  profile = tempProfile();
  app = await Apollo.launch(profile.dir, { APOLLO_TEST_HOOKS: '1' });
  main = await app.main();
  await app.send({ type: 'tab:navigate', url: `${site.url}/video` });
  await app.until((s) => app.activeTab(s).title === 'Video' && !app.activeTab(s).loading, 'vídeo');
  page = await app.page(`${site.url}/video`);
});
afterAll(async () => {
  page?.close();
  await app?.quit();
  await site?.close();
  profile?.cleanup();
});

const floating = () => page.eval<boolean>('!!document.pictureInPictureElement');
/** Onde fica o botão "Vídeo flutuante" em cima do vídeo (centro, 12 px abaixo do topo, 30 px de altura). */
const pipButtonAt = () => page.eval<{ x: number; y: number }>(`(() => { const r = document.querySelector('video').getBoundingClientRect();
  return { x: r.left + r.width / 2, y: Math.max(r.top, 0) + 12 + 15 }; })()`);
const mouse = async (type: string, p: { x: number; y: number }) => page.call('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1 });

describe('vídeo flutuante', () => {
  it('passar o mouse no vídeo mostra o botão em cima dele (como no Opera); clicar põe o vídeo flutuando', async () => {
    await app.until((s) => s.pip.available, 'vídeo detectado');
    expect(await app.ui.eval<boolean>(`!!document.getElementById('pip-btn')`)).toBe(false); // saiu do campo de endereço
    const at = await pipButtonAt();
    await mouse('mouseMoved', { x: at.x, y: at.y + 60 }); // no meio do vídeo
    await new Promise((r) => setTimeout(r, 400)); // o botão aparece (transição)
    await mouse('mouseMoved', at);
    await mouse('mousePressed', at);
    await mouse('mouseReleased', at);
    await app.until((s) => s.pip.active, 'flutuando');
    expect(await floating()).toBe(true);
    // O botão vive num shadow root fechado: a página não chega nele.
    expect(await page.eval<number>(`document.querySelectorAll('apollo-pip').length`)).toBe(1);
    expect(await page.eval<boolean>(`document.querySelector('apollo-pip').shadowRoot === null`)).toBe(true);
  });

  it('fechar pelo próprio vídeo flutuante: o Apollo percebe', async () => {
    await page.eval('document.exitPictureInPicture().then(() => true)');
    await app.until((s) => !s.pip.active, 'fechado');
  });

  it('botão direito no vídeo → "Vídeo flutuante"; de novo pelo botão fecha', async () => {
    await main.eval(`globalThis.__apolloTest.browser.lastPageMenu = null; true`);
    await page.mouseClick('video', 'right');
    await waitFor(() => main.eval<boolean>(`!!globalThis.__apolloTest.browser.lastPageMenu`), 'menu');
    expect(await main.eval<boolean>(`globalThis.__apolloTest.browser.lastPageMenu.run('Vídeo flutuante (picture-in-picture)')`)).toBe(true);
    await app.until((s) => s.pip.active, 'flutuando pelo menu');
    await app.send({ type: 'tab:pip' });
    await app.until((s) => !s.pip.active, 'fechado pelo botão');
    expect(await floating()).toBe(false);
  });

  it('sem a opção, trocar de aba não faz flutuar; com ela, faz', async () => {
    await app.send({ type: 'tab:new' });
    await new Promise((r) => setTimeout(r, 800));
    expect(await floating()).toBe(false);
    const s0 = await app.state();
    const videoTab = s0.tabs.find((t) => t.title === 'Video')!.id;
    await app.send({ type: 'tab:activate', tabId: videoTab });
    await app.send({ type: 'settings:auto-pip', on: true });
    await app.until((s) => s.settings.autoPip && s.activeTabId === videoTab, 'opção ligada');
    await app.send({ type: 'tab:new' });
    await waitFor(floating, 'flutuou ao trocar de aba');
  });
});

describe('vídeo flutuante em site com Trusted Types (YouTube)', () => {
  // Regressão: o YouTube exige Trusted Types e o botão era montado com innerHTML: o navegador
  // recusava e o botão nunca aparecia (sem vídeo flutuante pelo botão no YouTube).
  it('o botão aparece em cima do vídeo e põe o vídeo flutuando', async () => {
    await app.send({ type: 'tab:navigate', url: `${site.url}/video?tt=1` });
    await app.until((s) => app.activeTab(s).url.includes('tt=1') && !app.activeTab(s).loading, 'vídeo com Trusted Types');
    const tt = await app.page(`${site.url}/video?tt=1`);
    try {
      await waitFor(() => tt.eval<boolean>(`document.querySelector('video').readyState >= 1`), 'vídeo com imagem');
      const at = await tt.eval<{ x: number; y: number }>(`(() => { const r = document.querySelector('video').getBoundingClientRect();
        return { x: r.left + r.width / 2, y: Math.max(r.top, 0) + 12 + 15 }; })()`);
      const move = (type: string, p: { x: number; y: number }) => tt.call('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1 });
      await move('mouseMoved', { x: at.x, y: at.y + 60 });
      await waitFor(() => tt.eval<boolean>(`document.querySelectorAll('apollo-pip').length === 1`), 'botão no vídeo');
      await new Promise((r) => setTimeout(r, 400));
      await move('mouseMoved', at);
      await move('mousePressed', at);
      await move('mouseReleased', at);
      await waitFor(() => tt.eval<boolean>('!!document.pictureInPictureElement'), 'flutuando');
      await tt.eval(`document.exitPictureInPicture().then(() => true)`);
    } finally {
      tt.close();
    }
  });
});
