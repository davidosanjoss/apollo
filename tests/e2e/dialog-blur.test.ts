// Janela no meio (workspace, ler depois, histórico…): atrás dela, só desfoque. A página do
// site é nativa (fica por cima da UI) e some com a janela aberta: no lugar dela vai uma foto,
// desfocada pelo ::backdrop, sem escurecer nem clarear.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Apollo, sleep, startSite, tempProfile, waitFor, type TestSite } from './harness';

let site: TestSite;
let app: Apollo;
let profile: ReturnType<typeof tempProfile>;
beforeAll(async () => {
  site = await startSite();
  profile = tempProfile();
  app = await Apollo.launch(profile.dir);
});
afterAll(async () => {
  await app?.quit();
  await site?.close();
  profile?.cleanup();
});

const ui = <T>(js: string) => app.ui.eval<T>(js);
const shots = () => ui<{ x: number; y: number; w: number; h: number; jpeg: boolean }[]>(`[...document.querySelectorAll('#page-shots img')].map((i) => {
  const r = i.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, jpeg: i.src.startsWith('data:image/jpeg') }; })`);

describe('desfoque atrás das janelas', () => {
  it('foto da página no lugar dela enquanto a janela está aberta; some ao fechar', async () => {
    await app.send({ type: 'tab:navigate', url: `${site.url}/article` });
    await app.until((s) => app.activeTab(s).url.endsWith('/article') && !app.activeTab(s).loading, 'artigo');
    await sleep(400);
    await app.ui.mouseClick('#add-workspace');
    await waitFor(async () => (await shots()).length === 1, 'foto da página');
    const [shot] = await shots();
    const area = await ui<{ x: number; y: number; w: number; h: number }>(`(() => { const r = document.getElementById('page-area')?.getBoundingClientRect() ?? document.querySelector('#content, main')?.getBoundingClientRect(); return r ? { x: r.x, y: r.y, w: r.width, h: r.height } : null; })()`);
    expect(shot.jpeg).toBe(true);
    expect(shot.w).toBeGreaterThan(200);
    expect(shot.h).toBeGreaterThan(200);
    if (area) expect(Math.abs(shot.x - area.x)).toBeLessThan(40);
    // Só desfoque: fundo transparente.
    const backdrop = await ui<{ bg: string; filter: string }>(`(() => { const s = getComputedStyle(document.getElementById('ws-dialog'), '::backdrop'); return { bg: s.backgroundColor, filter: s.backdropFilter }; })()`);
    expect(backdrop.bg).toBe('rgba(0, 0, 0, 0)');
    expect(backdrop.filter).toContain('blur');
    await ui(`document.getElementById('ws-dialog').close(); true`);
    await waitFor(async () => (await shots()).length === 0, 'foto removida');
    // A página nativa voltou (o estado segue normal).
    expect(app.activeTab(await app.state()).url).toContain('/article');
  });

  it('trocar de janela direto (uma fecha, outra abre) não deixa a página por cima', async () => {
    await app.ui.mouseClick('#add-workspace');
    await waitFor(async () => (await shots()).length === 1, 'foto');
    await ui(`document.getElementById('ws-dialog').close(); document.getElementById('reading-dialog').showModal(); true`);
    await sleep(600);
    expect(await ui<boolean>(`document.getElementById('reading-dialog').open`)).toBe(true);
    expect((await shots()).length).toBe(1);
    await ui(`document.getElementById('reading-dialog').close(); true`);
    await waitFor(async () => (await shots()).length === 0, 'foto removida');
  });
});
