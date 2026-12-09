// Esconder um elemento com um clique: seletor na página, regra guardada para o site.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Apollo, sleep, startSite, tempProfile, waitFor, type Cdp, type TestSite } from './harness';

let site: TestSite;
let app: Apollo;
let profile: ReturnType<typeof tempProfile>;
let page: Cdp;

beforeAll(async () => {
  site = await startSite();
  profile = tempProfile();
  app = await Apollo.launch(profile.dir);
  await app.send({ type: 'tab:navigate', url: `${site.url}/hide-me` });
  await app.until((s) => app.activeTab(s).title === 'Esconder' && !app.activeTab(s).loading, 'página');
  page = await app.page(`${site.url}/hide-me`);
});
afterAll(async () => {
  page?.close();
  await app?.quit();
  await site?.close();
  profile?.cleanup();
});

const visible = (p: Cdp, sel: string) => p.eval<boolean>(`getComputedStyle(document.querySelector('${sel}')).display !== 'none'`);
const mouse = (type: string, x: number, y: number) => page.call('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });

describe('esconder elemento', () => {
  it('apontar e clicar esconde o elemento, e a página não recebe o clique', async () => {
    await page.eval(`window.__clicks = 0; document.addEventListener('click', () => window.__clicks++); true`);
    await app.send({ type: 'page:pick-element' });
    await waitFor(() => page.eval<boolean>(`!!document.querySelector('apollo-picker')`), 'seletor ligado');
    const r = await page.eval<{ x: number; y: number }>(`(() => { const b = document.querySelector('.anuncio-chato').getBoundingClientRect(); return { x: b.left + 50, y: b.top + 50 }; })()`);
    await mouse('mouseMoved', r.x, r.y);
    await sleep(100);
    await mouse('mousePressed', r.x, r.y);
    await mouse('mouseReleased', r.x, r.y);
    await waitFor(async () => !(await visible(page, '.anuncio-chato')), 'escondido');
    expect(await visible(page, '#texto')).toBe(true);
    expect(await page.eval<number>('window.__clicks')).toBe(0);
    expect(await page.eval<boolean>(`!document.querySelector('apollo-picker')`)).toBe(true);
    await app.until((s) => s.hiddenElements === 1, 'guardado para o site');
  });

  it('continua escondido ao recarregar e em outra aba do site', async () => {
    await app.send({ type: 'tab:new', url: `${site.url}/hide-me?title=Outra` });
    await app.until((s) => app.activeTab(s).title === 'Outra' && !app.activeTab(s).loading, 'outra aba');
    const other = await app.page(`${site.url}/hide-me?title=Outra`);
    await waitFor(async () => !(await visible(other, '.anuncio-chato')), 'escondido na outra aba');
    other.close();
  });

  it('Esc cancela sem esconder nada', async () => {
    const other = await app.page(`${site.url}/hide-me?title=Outra`);
    await app.send({ type: 'page:pick-element' });
    await waitFor(() => other.eval<boolean>(`!!document.querySelector('apollo-picker')`), 'seletor ligado');
    await other.call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await waitFor(() => other.eval<boolean>(`!document.querySelector('apollo-picker')`), 'cancelado');
    expect(await visible(other, '#texto')).toBe(true);
    expect((await app.state()).hiddenElements).toBe(1);
    other.close();
  });

  it('"mostrar de novo" devolve o elemento', async () => {
    await app.send({ type: 'page:unhide-elements' });
    await app.until((s) => s.hiddenElements === 0, 'regras apagadas');
    await sleep(500);
    const other = await app.page(`${site.url}/hide-me?title=Outra`);
    await waitFor(() => visible(other, '.anuncio-chato'), 'visível de novo');
    other.close();
  });
});
