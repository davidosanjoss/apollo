// Prévia de link: Shift+Alt+clique ou botão direito → janela por cima, sem criar aba.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Apollo, startSite, tempProfile, waitFor, type Cdp, type TestSite } from './harness';

let site: TestSite;
let app: Apollo;
let profile: ReturnType<typeof tempProfile>;
let page: Cdp;

beforeAll(async () => {
  site = await startSite();
  profile = tempProfile();
  app = await Apollo.launch(profile.dir, { APOLLO_TEST_HOOKS: '1' });
  await app.send({ type: 'tab:navigate', url: `${site.url}/preview-links` });
  await app.until((s) => app.activeTab(s).title === 'Links' && !app.activeTab(s).loading, 'página');
  page = await app.page(`${site.url}/preview-links`);
});
afterAll(async () => {
  page?.close();
  await app?.quit();
  await site?.close();
  profile?.cleanup();
});

/** Onde a página da prévia está, de verdade (processo principal). */
const previewBounds = async () => (await app.main()).eval<{ x: number; y: number; width: number; height: number; visible: boolean } | null>(`(() => {
  const p = globalThis.__apolloTest.browser.preview; const wc = p.webContents(); if (!wc) return null;
  const v = globalThis.__apolloTest.browser.win.contentView.children.find((c) => c.webContents === wc);
  return v ? { ...v.getBounds(), visible: v.getVisible() } : null; })()`);

describe('prévia de link', () => {
  it('Shift+Alt+clique abre a prévia por cima, no lugar da moldura, sem criar aba', async () => {
    const tabs = (await app.state()).tabs.length;
    const r = await page.eval<{ x: number; y: number }>(`(() => { const b = document.getElementById('l').getBoundingClientRect(); return { x: b.left + 5, y: b.top + 5 }; })()`);
    for (const type of ['mousePressed', 'mouseReleased']) {
      await page.call('Input.dispatchMouseEvent', { type, x: r.x, y: r.y, button: 'left', clickCount: 1, modifiers: 1 /* Alt */ | 8 /* Shift */ });
    }
    const s = await app.until((x) => x.preview?.title === 'Destino', 'prévia carregada');
    expect(s.tabs.length).toBe(tabs);
    expect(app.activeTab(s).title).toBe('Links'); // a aba não navegou
    expect(await app.ui.eval<boolean>(`document.getElementById('preview-dialog').open`)).toBe(true);
    const frame = await app.ui.eval<{ x: number; y: number; width: number; height: number }>(`(() => { const r = document.getElementById('preview-frame').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })()`);
    const b = await waitFor(async () => { const v = await previewBounds(); return v?.visible ? v : null; }, 'prévia à mostra');
    expect(Math.abs(b.x - frame.x)).toBeLessThan(2);
    expect(Math.abs(b.width - frame.width)).toBeLessThan(2);
    expect(await app.ui.eval<string>(`document.getElementById('preview-title').textContent`)).toBe('Destino');
  });

  it('"Abrir em aba" leva a página para uma aba nova e fecha a prévia', async () => {
    const tabs = (await app.state()).tabs.length;
    await app.ui.eval(`document.getElementById('preview-tab').click(); true`);
    const s = await app.until((x) => !x.preview && x.tabs.length === tabs + 1, 'virou aba');
    expect(app.activeTab(s).url).toBe(`${site.url}/page?title=Destino`);
    expect(await app.ui.eval<boolean>(`document.getElementById('preview-dialog').open`)).toBe(false);
    expect(await previewBounds()).toBeNull();
  });

  it('pelo botão direito; Esc dentro da prévia fecha', async () => {
    await app.send({ type: 'tab:activate', tabId: (await app.state()).tabs.find((t) => t.title === 'Links')!.id });
    const main = await app.main();
    await main.eval(`globalThis.__apolloTest.browser.openPreview(${JSON.stringify(`${site.url}/page?title=Outra`)}, globalThis.__apolloTest.browser.activeWorkspaceId); true`);
    await app.until((x) => x.preview?.title === 'Outra', 'prévia');
    await waitFor(async () => (await previewBounds())?.visible, 'à mostra');
    // Tecla pelo Electron (passa pelo before-input-event, como uma tecla de verdade).
    await main.eval(`globalThis.__apolloTest.browser.preview.webContents().sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); true`);
    await app.until((x) => !x.preview, 'fechou');
    await waitFor(async () => !(await app.ui.eval<boolean>(`document.getElementById('preview-dialog').open`)), 'moldura fechada');
  });
});
