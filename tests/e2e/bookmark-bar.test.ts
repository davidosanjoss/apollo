// Barra de favoritos por workspace: pastas, subpastas, menus nativos, arrastar, gerenciador.
// Também: ferramentas no rodapé da barra direita e a janela de histórico.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Apollo, startSite, tempProfile, waitFor, type Cdp, type TestSite } from './harness';

let site: TestSite;
let app: Apollo;
let profile: ReturnType<typeof tempProfile>;
let main: Cdp;

beforeAll(async () => {
  site = await startSite();
  profile = tempProfile();
  app = await Apollo.launch(profile.dir, { APOLLO_TEST_HOOKS: '1' });
  main = await app.main();
});
afterAll(async () => {
  await app?.quit();
  await site?.close();
  profile?.cleanup();
});

const ui = <T>(js: string) => app.ui.eval<T>(js);
const bar = () => ui<string[]>(`[...document.querySelectorAll('#bookmark-items .bm')].filter((b) => !b.hidden).map((b) => b.querySelector('.label').textContent)`);
/** Menu por cima da página (pastas, "⋯"): o que está aberto e as linhas. */
const popover = () => main.eval<{ menuId: string; title: string; labels: string[] } | null>(`(() => { const p = globalThis.__apolloTest.browser.popover;
  const s = p.lastShown; return p.openMenu && s ? { menuId: s.menuId, title: s.title, labels: s.items.map((i) => i.label) } : null; })()`);
const pickPopover = (label: string, action = 'open') => main.eval<boolean>(`(() => { const b = globalThis.__apolloTest.browser;
  const it = b.popover.lastShown.items.find((i) => i.label === ${JSON.stringify(label)}); if (!it) return false;
  b.pickPopover({ itemId: it.id, action: ${JSON.stringify(action)}, newTab: false }); return true; })()`);
const menuLabels = (path: string[] = []) => main.eval<string[]>(`(() => { let items = globalThis.__apolloTest.browser.lastMenu;
  for (const l of ${JSON.stringify(path)}) items = items.find((i) => i.label === l).submenu;
  return items.map((i) => i.type === 'separator' ? '—' : i.label); })()`);
const clickMenu = (path: string[]) => main.eval<boolean>(`(() => { let items = globalThis.__apolloTest.browser.lastMenu; let it;
  for (const l of ${JSON.stringify(path)}) { it = items.find((i) => i.label === l); if (!it) return false; items = it.submenu; }
  it.click(); return true; })()`);
const dialogOpen = (id: string) => ui<boolean>(`document.getElementById('${id}').open`);
async function open(title: string) {
  await app.send({ type: 'tab:navigate', url: `${site.url}/page?title=${encodeURIComponent(title)}` });
  await app.until((s) => app.activeTab(s).title === title && !app.activeTab(s).loading, title);
}
async function star(title: string) {
  await open(title);
  await app.send({ type: 'bookmark:add' });
  await app.until((s) => s.bookmarks.some((b) => b.title === title), `favorito ${title}`);
}
async function dialogSubmit(name: string, folderLabel?: string) {
  await waitFor(() => dialogOpen('bookmark-dialog'), 'diálogo');
  await ui(`(() => { document.getElementById('bookmark-title').value = ${JSON.stringify(name)};
    ${folderLabel ? `const sel = document.getElementById('bookmark-folder');
      sel.value = [...sel.options].find((o) => o.textContent.trim() === ${JSON.stringify(folderLabel)}).value;` : ''}
    document.getElementById('bookmark-form').requestSubmit(); return true; })()`);
  await waitFor(async () => !(await dialogOpen('bookmark-dialog')), 'diálogo fechou');
}
/** Arrastar do HTML5 (o mouse do CDP não inicia drag-and-drop), soltando a `ratio` da altura do alvo (lista vertical). */
const dragTo = (from: string, to: string, ratio: number) => ui(`(() => {
  const a = document.querySelector(${JSON.stringify(from)}), b = document.querySelector(${JSON.stringify(to)});
  const r = b.getBoundingClientRect(); const dt = new DataTransfer();
  const ev = (type, el) => el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt,
    clientX: r.left + r.width / 2, clientY: r.top + r.height * ${ratio} }));
  ev('dragstart', a); ev('dragover', b); ev('drop', b); ev('dragend', a); return true; })()`);
const id = async (title: string) => (await app.state()).bookmarks.find((b) => b.title === title)!.id;

describe('barra de favoritos', () => {
  it('aparece vazia com uma dica; favoritar põe na barra', async () => {
    expect(await ui<boolean>(`!document.getElementById('bookmark-bar').hidden`)).toBe(true);
    expect(await ui<string>(`document.querySelector('#bookmark-bar .empty').textContent`)).toContain('favoritos aparecem aqui');
    await star('Moodle');
    await star('Outlook');
    await waitFor(async () => (await bar()).join() === 'Moodle,Outlook', 'na barra lateral');
  });

  it('botão direito na barra → "Nova pasta…" → nome → pasta na barra', async () => {
    await app.send({ type: 'bookmark:context', bookmarkId: null, x: 100, y: 100 });
    expect(await menuLabels()).toContain('Nova pasta…');
    await clickMenu(['Nova pasta…']);
    await dialogSubmit('Faculdade');
    await waitFor(async () => (await bar()).some((t) => t.includes('Faculdade')), 'pasta na barra');
    expect((await app.state()).bookmarks.find((b) => b.title === 'Faculdade')).toMatchObject({ folder: true, parentId: null });
  });

  it('subpasta pelo gerenciador (＋ na pasta)', async () => {
    await app.send({ type: 'bookmark:context', bookmarkId: null, x: 100, y: 100 });
    await clickMenu(['Gerenciar favoritos…']);
    await waitFor(() => dialogOpen('bookmarks-manager'), 'gerenciador');
    // Regressão (CI do release v0.11.0): o ícone sem tamanho fixo mudava a linha de largura
    // quando o favicon falhava e virava a inicial, e o clique no "＋" errava o botão.
    expect(await ui<string[]>(`[...document.querySelectorAll('#bm-tree .row .i')].map((i) => {
      const r = i.getBoundingClientRect(); return r.width + 'x' + r.height; })`)).toSatisfy((a: string[]) => a.length > 0 && a.every((x) => x === '16x16'));
    const fac = await id('Faculdade');
    // Regressão (CI do release v0.12.0): a árvore era refeita a cada estado (aba carregando…) e
    // o clique se perdia quando os botões eram trocados entre apertar e soltar o mouse.
    const plus = `#bm-tree li[data-bookmark-id="${fac}"] > .row button[title="Nova subpasta"]`;
    await ui(`(document.querySelector(${JSON.stringify(plus)}).dataset.marca = '1', true)`);
    await app.send({ type: 'tab:navigate', url: `${site.url}/page?title=Outra` });
    await app.until((x) => app.activeTab(x).title === 'Outra' && !app.activeTab(x).loading, 'outra página');
    expect(await ui<string | undefined>(`document.querySelector(${JSON.stringify(plus)}).dataset.marca`)).toBe('1');
    await app.ui.mouseClick(plus);
    await dialogSubmit('Cálculo');
    const s = await app.until((x) => x.bookmarks.some((b) => b.title === 'Cálculo'), 'subpasta');
    expect(s.bookmarks.find((b) => b.title === 'Cálculo')!.parentId).toBe(fac);
    await waitFor(() => ui<boolean>(`[...document.querySelectorAll('#bm-tree li li .t')].some((t) => t.textContent === 'Cálculo')`), 'subpasta na árvore');
    await ui(`document.getElementById('bookmarks-manager').close(); true`);
  });

  it('editar o favorito e escolher a pasta: sai da barra e entra na subpasta', async () => {
    await app.send({ type: 'bookmark:context', bookmarkId: await id('Moodle'), x: 100, y: 100 });
    await clickMenu(['Editar…']);
    await dialogSubmit('Moodle UFMG', '📁 Cálculo');
    const s = await app.until((x) => x.bookmarks.find((b) => b.title === 'Moodle UFMG')?.parentId === x.bookmarks.find((b) => b.title === 'Cálculo')!.id, 'movido');
    expect(s.bookmarks.length).toBe(4);
    await waitFor(async () => !(await bar()).some((t) => t.includes('Moodle')), 'saiu da barra');
  });

  it('pasta mostra as duas primeiras letras; clicar abre o menu dela por cima da página', async () => {
    const fac = await id('Faculdade');
    expect(await ui<string>(`document.querySelector('.bm[data-bookmark-id="${fac}"] .mark').textContent`)).toBe('Fa');
    expect(await ui<string>(`document.querySelector('.bm[data-bookmark-id="${fac}"]').title`)).toBe('Pasta Faculdade');
    await app.ui.mouseClick(`#bookmark-items .bm[data-bookmark-id="${fac}"]`);
    await waitFor(async () => (await popover())?.labels.includes('Cálculo ›'), 'menu da pasta');
    expect((await popover())!.title).toBe('Faculdade');
    // Subpasta abre o menu dela; o favorito abre o site.
    await pickPopover('Cálculo ›');
    await waitFor(async () => (await popover())?.title === 'Cálculo', 'menu da subpasta');
    expect((await popover())!.labels).toEqual(['Moodle UFMG']);
    await pickPopover('Moodle UFMG');
    await app.until((s) => app.activeTab(s).title === 'Moodle', 'abriu o favorito');
    await waitFor(async () => (await popover()) === null, 'menu fechou');
  });

  it('arrastar um favorito para o meio da pasta põe dentro dela; para a borda, reordena', async () => {
    const out = await id('Outlook');
    const fac = await id('Faculdade');
    await dragTo(`.bm[data-bookmark-id="${out}"]`, `.bm[data-bookmark-id="${fac}"]`, 0.5);
    await app.until((s) => s.bookmarks.find((b) => b.id === out)!.parentId === fac, 'dentro da pasta');
    // Do gerenciador de volta para a barra (antes da pasta).
    await app.send({ type: 'bookmark:move', bookmarkId: out, parentId: null, index: 0 });
    await waitFor(async () => (await bar())[0]?.includes('Outlook'), 'de volta, antes da pasta');
    await dragTo(`.bm[data-bookmark-id="${out}"]`, `.bm[data-bookmark-id="${fac}"]`, 0.95);
    await waitFor(async () => (await bar())[1]?.includes('Outlook'), 'depois da pasta');
  });

  it('pasta não entra na própria subpasta', async () => {
    await app.send({ type: 'bookmark:move', bookmarkId: await id('Faculdade'), parentId: await id('Cálculo'), index: 0 });
    expect((await app.state()).bookmarks.find((b) => b.title === 'Faculdade')!.parentId).toBeNull();
  });

  it('muitos favoritos: a lista da barra lateral rola (nenhum some)', async () => {
    for (let i = 0; i < 30; i++) await app.send({ type: 'bookmark:add-folder', title: `Pasta ${i}`, parentId: null });
    await app.until((x) => x.bookmarks.filter((b) => b.parentId === null).length === 32, '32 itens');
    await waitFor(async () => (await bar()).length === 32, 'todos na lista');
    expect(await ui<boolean>(`(() => { const l = document.getElementById('bookmark-items'); return l.scrollHeight > l.clientHeight; })()`)).toBe(true);
    // As ferramentas de baixo continuam na tela.
    expect(await ui<boolean>(`document.getElementById('settings-btn').getBoundingClientRect().bottom <= innerHeight`)).toBe(true);
  });

  it('excluir pasta (botão direito) leva o que tem dentro', async () => {
    await app.send({ type: 'bookmark:context', bookmarkId: await id('Faculdade'), x: 1, y: 1 });
    await clickMenu(['Excluir a pasta (e o que tem dentro)']);
    const s = await app.until((x) => !x.bookmarks.some((b) => b.title === 'Faculdade'), 'excluída');
    expect(s.bookmarks.some((b) => b.title === 'Moodle UFMG' || b.title === 'Cálculo')).toBe(false);
  });

  it('Ctrl+Shift+B esconde e mostra a barra (fica salvo)', async () => {
    await main.eval(`globalThis.__apolloTest.browser.runShortcut('bookmark-bar'); true`);
    await waitFor(() => ui<boolean>(`document.getElementById('bookmark-bar').hidden`), 'escondida');
    await app.quit();
    app = await Apollo.launch(profile.dir, { APOLLO_TEST_HOOKS: '1' });
    main = await app.main();
    expect((await app.state()).settings.bookmarkBar).toBe(false);
    await app.send({ type: 'settings:bookmark-bar', show: true });
    await waitFor(() => ui<boolean>(`!document.getElementById('bookmark-bar').hidden`), 'de volta');
  });

  it('cada workspace tem a própria barra', async () => {
    await app.send({ type: 'workspace:create', name: 'Banco', color: '#22aa66', home: '' });
    await app.until((s) => s.workspaces.length === 2 && s.bookmarks.length === 0, 'outro workspace sem favoritos');
    await waitFor(() => ui<boolean>(`!!document.querySelector('#bookmark-bar .empty')`), 'barra vazia');
  });
});

describe('ferramentas na barra direita e histórico', () => {
  const railShown = () => ui<string[]>(`[...document.querySelectorAll('#panel-rail .tool')].filter((b) => !b.hidden).map((b) => b.id)`);
  it('as funcionalidades ficam no rodapé da barra direita; o "⋯" mostra todas', async () => {
    expect(await railShown()).toEqual(['ai-btn', 'notes-btn', 'focus-btn', 'palette-btn', 'reading-list-btn', 'history-btn', 'memory-btn', 'more-btn']);
    expect(await ui<number>(`document.querySelectorAll('#navbar #palette-btn, #navbar #memory-btn, #navbar #downloads-btn').length`)).toBe(0);
    await app.ui.mouseClick('#more-btn');
    await waitFor(async () => (await popover())?.menuId === 'features', 'menu ⋯');
    expect((await popover())!.labels).toEqual(['Painel de IA', 'Notas deste site', 'Modo foco', 'Buscar abas e comandos', 'Ler depois', 'Histórico',
      'Downloads', 'Monitor de memória', 'Capturar a página', 'Tela dividida']);
  });

  it('ligar o interruptor fixa na barra (fica salvo); clicar na linha abre a funcionalidade', async () => {
    await pickPopover('Downloads', 'toggle');
    await waitFor(async () => (await railShown()).includes('downloads-btn'), 'downloads fixado');
    expect(await main.eval<boolean | undefined>(`globalThis.__apolloTest.browser.popover.lastShown.items.find((i) => i.id === 'downloads').toggle`)).toBe(true);
    await pickPopover('Histórico', 'toggle');
    await waitFor(async () => !(await railShown()).includes('history-btn'), 'histórico tirado');
    await pickPopover('Histórico');
    await waitFor(() => dialogOpen('history-dialog'), 'histórico abriu pelo menu');
    await ui(`document.getElementById('history-dialog').close(); true`);
    expect(JSON.parse(await ui<string>(`localStorage.getItem('apollo.rail')`))).toEqual(['ai', 'notes', 'focus', 'palette', 'reading-list', 'downloads', 'memory']);
    await pickPopover('Histórico', 'toggle').catch(() => false); // o menu já fechou: não faz nada
    await app.ui.mouseClick('#more-btn');
    await waitFor(async () => (await popover())?.menuId === 'features', 'menu ⋯ de novo');
    await pickPopover('Histórico', 'toggle');
    await pickPopover('Downloads', 'toggle');
    await waitFor(async () => (await railShown()).includes('history-btn') && !(await railShown()).includes('downloads-btn'), 'de volta ao padrão');
    await main.eval(`globalThis.__apolloTest.browser.pickPopover(null); true`);
  });

  it('janela de histórico: lista por dia, busca, apaga um item e abre ao clicar', async () => {
    await open('Cálculo Diferencial');
    await open('Álgebra Linear');
    await app.send({ type: 'tab:new' });
    await app.ui.mouseClick('#history-btn');
    await waitFor(() => dialogOpen('history-dialog'), 'histórico aberto');
    const titles = () => ui<string[]>(`[...document.querySelectorAll('#history-list .entry .t')].map((t) => t.textContent)`);
    await waitFor(async () => (await titles()).join() === 'Álgebra Linear,Cálculo Diferencial', 'mais recente primeiro');
    expect(await ui<string>(`document.querySelector('#history-list .day').textContent`)).toBe('Hoje');
    await ui(`(() => { const q = document.getElementById('history-q'); q.value = 'calculo'; q.dispatchEvent(new Event('input')); return true; })()`);
    await waitFor(async () => (await titles()).join() === 'Cálculo Diferencial', 'filtrado');
    await app.ui.mouseClick('#history-list .entry button[title="Apagar do histórico"]');
    await waitFor(async () => (await titles()).length === 0, 'apagado');
    await ui(`(() => { const q = document.getElementById('history-q'); q.value = ''; q.dispatchEvent(new Event('input')); return true; })()`);
    await waitFor(async () => (await titles()).join() === 'Álgebra Linear', 'sobrou um');
    await app.ui.mouseClick('#history-list .entry .t');
    await app.until((s) => app.activeTab(s).title === 'Álgebra Linear', 'abriu na aba (estava na página inicial)');
    expect(await dialogOpen('history-dialog')).toBe(false);
  });
});

describe('ícones nas pastas', () => {
  // Pedido do usuário: favoritos dentro de pastas apareciam sem o ícone do site (o menu
  // nativo não carrega endereços; o ícone é baixado e decodificado antes de abrir o menu).
  it('favorito dentro da pasta mostra o ícone do site no menu', async () => {
    await app.send({ type: 'tab:navigate', url: `${site.url}/iconpage?title=Com%20%C3%ADcone` });
    await app.until((s) => app.activeTab(s).title === 'Com ícone' && Boolean(app.activeTab(s).favicon), 'página com ícone');
    await app.send({ type: 'bookmark:add' });
    await app.until((s) => s.bookmarks.some((b) => b.title === 'Com ícone' && b.favicon), 'favorito com ícone');
    await app.send({ type: 'bookmark:add-folder', title: 'Ícones', parentId: null });
    await app.until((s) => s.bookmarks.some((b) => b.title === 'Ícones'), 'pasta');
    await app.send({ type: 'bookmark:move', bookmarkId: await id('Com ícone'), parentId: await id('Ícones'), index: 0 });
    await app.until((s) => s.bookmarks.find((b) => b.title === 'Com ícone')?.parentId !== null, 'na pasta');
    await app.send({ type: 'bookmark:menu', folderId: await id('Ícones'), x: 10, y: 10 });
    await waitFor(async () => (await menuLabels()).includes('Com ícone'), 'menu da pasta');
    expect(await main.eval<number[] | null>(`(() => { const it = globalThis.__apolloTest.browser.lastMenu.find((i) => i.label === 'Com ícone');
      if (!it.icon || it.icon.isEmpty()) return null; const s = it.icon.getSize(); return [s.width, s.height]; })()`)).toEqual([16, 16]);
  });
});
