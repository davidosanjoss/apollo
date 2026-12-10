// Menus no estilo do Apollo: o botão direito (página e aba) abre o menu por cima da página,
// não o nativo. Aqui ele aparece de verdade (APOLLO_TEST_MENUS).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Apollo, startSite, tempProfile, waitFor, type Cdp, type TestSite } from './harness';

let site: TestSite;
let app: Apollo;
let profile: ReturnType<typeof tempProfile>;
let page: Cdp;
let main: Cdp;

const B = 'globalThis.__apolloTest.browser';
/** O que o menu está mostrando (linhas desenhadas na própria view do menu). */
const shown = () => main.eval<{ open: boolean; dense: boolean; rows: string[] } | null>(`(async () => {
  const p = ${B}.popover; if (p.openMenu !== 'app-menu' || !p.view) return null;
  return { open: true, ...(await p.view.webContents.executeJavaScript(\`({ dense: document.body.classList.contains('dense'),
    rows: [...document.querySelectorAll('#list li')].map((li) => li.classList.contains('sep') ? '—'
      : (li.querySelector('.open').disabled ? '(x) ' : '') + (li.querySelector('.open').getAttribute('aria-checked') === 'true' ? '✓ ' : '')
        + li.querySelector('.label').textContent + (li.querySelector('.chevron') ? ' ›' : '')) })\`)) };
})()`);
const pick = (label: string) => main.eval<boolean>(`(() => { const b = ${B};
  const it = b.popover.lastShown.items.find((i) => i.label === ${JSON.stringify(label)}); if (!it) return false;
  b.pickPopover({ itemId: it.id, action: 'open', newTab: false }); return true; })()`);
const closed = async () => (await main.eval<string | null>(`${B}.popover.openMenu`)) === null;

beforeAll(async () => {
  site = await startSite();
  profile = tempProfile();
  app = await Apollo.launch(profile.dir, { APOLLO_TEST_HOOKS: '1', APOLLO_TEST_MENUS: '1' });
  main = await app.main();
  await app.send({ type: 'tab:navigate', url: `${site.url}/ctx` });
  await app.until((s) => app.activeTab(s).title === 'Contexto' && !app.activeTab(s).loading, 'página');
  page = await app.page(`${site.url}/ctx`);
});
afterAll(async () => {
  page?.close();
  await app?.quit();
  await site?.close();
  profile?.cleanup();
});

describe('menus no estilo do Apollo', () => {
  it('botão direito na página: menu compacto por cima da página; Copiar age na página', async () => {
    await page.eval(`(() => { const c = document.getElementById('campo'); c.focus(); c.select(); return true; })()`);
    await page.mouseClick('#campo', 'right');
    // Regressão (teste instável em paralelo): o menu já constava como aberto antes de a view
    // desenhar as linhas; lido nesse meio-tempo, vinha vazio e sem o estilo compacto.
    const m = await waitFor(async () => { const x = await shown(); return x?.rows.length ? x : null; }, 'menu aberto');
    expect(m.dense).toBe(true);
    expect(m.rows).toContain('Copiar');
    expect(m.rows).toContain('—');
    // Regressão: o título escondido ainda ocupava espaço e a divisória tinha a altura de uma
    // linha; o menu passava da altura calculada e ganhava barra de rolagem.
    expect(await main.eval<boolean>(`${B}.popover.view.webContents.executeJavaScript(
      "(() => { const l = document.getElementById('list'); return l.scrollHeight <= l.clientHeight && getComputedStyle(document.getElementById('title')).display === 'none'; })()")`)).toBe(true);
    await pick('Copiar');
    await waitFor(async () => (await main.eval<string>('globalThis.__apolloTest.clipboard()')) === 'xyzzyq', 'copiado');
    expect(await closed()).toBe(true);
  });

  it('o menu abre onde o botão direito foi clicado', async () => {
    // Regressão: o ponto vinha da posição global do cursor, que o Wayland não informa (0, 0);
    // o menu ficava preso no canto superior esquerdo da janela.
    await page.eval(`(() => { const t = document.getElementById('texto'); t.style.marginLeft = '300px'; return true; })()`);
    const at = await page.eval<{ x: number; y: number }>(`(() => { const r = document.getElementById('texto').getBoundingClientRect();
      return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
    await page.mouseClick('#texto', 'right');
    await waitFor(() => shown(), 'menu aberto');
    const r = await main.eval<{ menu: Electron.Rectangle; tab: Electron.Rectangle; win: number[] }>(`(() => { const b = ${B};
      const tab = b.win.contentView.children.find((v) => v.webContents?.getURL?.().endsWith('/ctx'));
      return { menu: b.popover.view.getBounds(), tab: tab.getBounds(), win: b.win.getContentSize() }; })()`);
    const want = { x: r.tab.x + at.x, y: r.tab.y + at.y };
    // Abre para a direita e para baixo do ponto; sem espaço, vira para o outro lado.
    expect([want.x, want.x - r.menu.width]).toContain(r.menu.x);
    expect([want.y, want.y - r.menu.height, r.win[1] - r.menu.height]).toContain(r.menu.y);
    expect(r.menu.x).toBeGreaterThan(0);
    await main.eval(`${B}.popover.view.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); true`);
    await waitFor(() => closed(), 'fechado');
  });

  it('Esc fecha', async () => {
    await page.mouseClick('#texto', 'right');
    await waitFor(() => shown(), 'menu aberto');
    await main.eval(`${B}.popover.view.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); true`);
    await waitFor(() => closed(), 'fechado');
  });

  it('menu da aba: ✓, atalho e submenu com Voltar', async () => {
    const s0 = await app.state();
    await app.send({ type: 'group:create', tabId: s0.activeTabId! });
    const group = (await app.until((x) => x.groups.length === 1, 'grupo')).groups[0];
    await app.send({ type: 'tab:new' });
    await app.send({ type: 'tab:navigate', url: `${site.url}/page?title=Solta` });
    const s = await app.until((x) => app.activeTab(x).title === 'Solta', 'aba solta');
    // A aba nova entrou no grupo da anterior: tira pelo próprio menu. (Nada de app.state()
    // com o menu aberto: ele manda o foco para a página, e isso fecha o menu, como clicar fora.)
    await app.send({ type: 'tab:menu', tabId: s.activeTabId!, x: 200, y: 60 });
    await waitFor(async () => (await shown())?.rows.includes('Remover do grupo'), 'menu da aba');
    await pick('Remover do grupo');
    await app.until((x) => app.activeTab(x).groupId === null, 'fora do grupo');
    await waitFor(() => closed(), 'fechado');
    await app.send({ type: 'tab:menu', tabId: s.activeTabId!, x: 200, y: 60 });
    const m = await waitFor(async () => { const x = await shown(); return x?.rows.includes('Mover para o grupo ›') ? x : null; }, 'menu da aba');
    expect(m.rows).toContain('Manter sempre ativa (não hibernar)'); // caixa desmarcada: sem ✓
    expect(m.rows).toContain('(x) Hibernar agora'); // desativado
    expect(m.rows).toContain('Mover para o grupo ›');
    await pick('Mover para o grupo');
    const sub = await waitFor(async () => { const x = await shown(); return x?.rows[0] === 'Voltar' ? x : null; }, 'submenu');
    expect(sub.rows.length).toBe(2);
    await pick('Voltar');
    await waitFor(async () => (await shown())?.rows.includes('Mover para o grupo ›'), 'de volta');
    await pick('Mover para o grupo');
    await waitFor(async () => (await shown())?.rows[0] === 'Voltar', 'submenu de novo');
    await pick(sub.rows[1]);
    await app.until((x) => app.activeTab(x).groupId === group.id, 'movida para o grupo');
    await waitFor(() => closed(), 'fechado');
  });
});
