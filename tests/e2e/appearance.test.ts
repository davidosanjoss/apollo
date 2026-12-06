// Configurações → Aparência: claro, escuro, sistema e personalizado (interface e janelas por cima da página).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Apollo, startSite, tempProfile, waitFor, type TestSite } from './harness';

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
const dark = () => ui<boolean>(`matchMedia('(prefers-color-scheme: dark)').matches`);
const accent = () => ui<string>(`getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()`);

describe('aparência', () => {
  it('a seção abre nas configurações com os quatro temas; o sistema vem marcado', async () => {
    await app.ui.mouseClick('#settings-btn');
    await app.ui.mouseClick('#settings-nav button[data-section="appearance"]');
    await waitFor(() => ui<boolean>(`!document.querySelector('.settings-section[data-section="appearance"]').hidden`), 'seção');
    expect(await ui<string[]>(`[...document.querySelectorAll('.theme-card .theme-name')].map((n) => n.textContent)`))
      .toEqual(['Sistema', 'Claro', 'Escuro', 'Personalizado']);
    expect(await ui<string>(`document.querySelector('.theme-card.on').dataset.theme`)).toBe('system');
    expect(await ui<boolean>(`document.getElementById('theme-custom').hidden`)).toBe(true);
  });

  it('escuro e claro valem na hora (a interface troca de esquema)', async () => {
    await app.ui.mouseClick('.theme-card[data-theme="dark"]');
    await app.until((s) => s.settings.appearance.theme === 'dark', 'salvo escuro');
    await waitFor(dark, 'interface escura');
    await app.ui.mouseClick('.theme-card[data-theme="light"]');
    await waitFor(async () => !(await dark()), 'interface clara');
  });

  it('personalizado: base, cor de destaque e tom; vale também nas janelas por cima da página', async () => {
    await app.ui.mouseClick('.theme-card[data-theme="custom"]');
    await waitFor(() => ui<boolean>(`!document.getElementById('theme-custom').hidden`), 'opções do personalizado');
    await app.ui.mouseClick('#theme-accent .theme-sw[data-color="#db61a2"]');
    await app.ui.mouseClick('#theme-base button[data-base="dark"]');
    const s = await app.until((x) => x.settings.appearance.theme === 'custom' && x.settings.appearance.custom.accent === '#db61a2'
      && x.settings.appearance.custom.base === 'dark', 'personalizado salvo');
    expect(s.settings.appearance.custom.tint).toBe('#8a8f98');
    await waitFor(async () => (await accent()) === '#db61a2', 'destaque na interface');
    await waitFor(dark, 'base escura');

    // A folha da memória (página própria, por cima do site) recebe as mesmas cores.
    await app.send({ type: 'tab:navigate', url: `${site.url}/page?title=Um` });
    await app.send({ type: 'memory:toggle', open: true });
    const sheet = await app.page('apollo://sheet/index.html?memory');
    await waitFor(async () => (await sheet.eval<string>(`getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()`)) === '#db61a2', 'destaque na folha');
    await app.send({ type: 'memory:toggle', open: false });
  });

  it('voltar ao sistema tira as cores próprias', async () => {
    // O botão alterna: só abre se as configurações tiverem fechado.
    if (await ui<boolean>(`document.getElementById('settings-page').hidden`)) await app.ui.mouseClick('#settings-btn');
    await app.ui.mouseClick('#settings-nav button[data-section="appearance"]');
    await app.ui.mouseClick('.theme-card[data-theme="system"]');
    await app.until((s) => s.settings.appearance.theme === 'system', 'sistema');
    await waitFor(async () => (await ui<string>(`document.documentElement.style.getPropertyValue('--accent')`)) === '', 'sem cor própria');
  });
});
