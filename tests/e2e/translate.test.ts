// Tradução local da página: o Apollo descobre o idioma, oferece traduzir na barra de endereço,
// troca o texto no lugar e volta ao original. Aqui com um tradutor falso ("[pt] texto"); o motor
// de verdade (Bergamot + modelos baixados) fica em translate-real.test.ts (opcional).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Apollo, startSite, tempProfile, waitFor, type TestSite } from './harness';

let site: TestSite;
let app: Apollo;
let profile: ReturnType<typeof tempProfile>;

beforeAll(async () => {
  site = await startSite();
  profile = tempProfile();
  app = await Apollo.launch(profile.dir, { APOLLO_TEST_FAKE_TRANSLATE: '1' });
});
afterAll(async () => {
  await app?.quit();
  await site?.close();
  profile?.cleanup();
});

const ui = <T>(expr: string) => app.ui.eval<T>(expr);

describe('tradução local', () => {
  it('página em inglês: botão "traduzir"; traduz no lugar e volta ao original', async () => {
    await app.send({ type: 'tab:navigate', url: `${site.url}/ingles` });
    const s = await app.until((x) => x.translate !== null && !app.activeTab(x).loading, 'idioma detectado');
    expect(s.translate).toMatchObject({ from: 'en', fromName: 'inglês', to: 'pt', status: 'idle' });
    expect(await ui<boolean>(`document.getElementById('translate-btn').hidden`)).toBe(false);
    expect(await ui<string>(`document.getElementById('translate-btn').title`)).toContain('Traduzir do inglês para o português');

    await app.ui.mouseClick('#translate-btn');
    await app.until((x) => x.translate?.status === 'translated', 'traduzida');
    const page = await app.page(`${site.url}/ingles`);
    expect(await page.eval<string>(`document.getElementById('t').textContent`)).toBe('[pt] The browser is fast and private.');
    expect(await page.eval<string>(`document.getElementById('busca').placeholder`)).toBe('[pt] Search the web');
    expect(await page.eval<string>(`document.querySelector('code').textContent`)).toBe('npm install apollo'); // código fica

    // Conteúdo que aparece depois também é traduzido.
    await page.eval(`(() => { const p = document.createElement('p'); p.id = 'novo'; p.textContent = 'More news arrived today.'; document.body.append(p); return true; })()`);
    await waitFor(() => page.eval<string>(`document.getElementById('novo').textContent`).then((t) => t === '[pt] More news arrived today.'), 'conteúdo novo traduzido');

    await app.ui.mouseClick('#translate-btn'); // mostrar original
    await app.until((x) => x.translate?.status === 'idle', 'original');
    await waitFor(() => page.eval<string>(`document.getElementById('t').textContent`).then((t) => t === 'The browser is fast and private.'), 'texto original');
    page.close();
  });

  it('página já no idioma escolhido: nada a oferecer', async () => {
    await app.send({ type: 'tab:navigate', url: `${site.url}/portugues` });
    await app.until((x) => app.activeTab(x).title === 'Português' && !app.activeTab(x).loading, 'página');
    await new Promise((r) => setTimeout(r, 800));
    expect((await app.state()).translate).toBeNull();
    expect(await ui<boolean>(`document.getElementById('translate-btn').hidden`)).toBe(true);
  });

  it('trocar o idioma de destino (Configurações) muda a oferta', async () => {
    await app.send({ type: 'settings:translate-to', lang: 'en' });
    const s = await app.until((x) => x.translate?.from === 'pt', 'oferta para inglês');
    expect(s.translate).toMatchObject({ to: 'en', toName: 'inglês' });
    await app.send({ type: 'settings:translate-to', lang: 'pt' });
  });
});
