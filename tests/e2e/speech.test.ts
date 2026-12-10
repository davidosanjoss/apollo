// Leitura em voz alta: o Apollo pega o texto da página (seleção, artigo ou página), divide em
// trechos, sintetiza e toca na UI, trecho após trecho. Aqui com uma voz falsa (um tom curto por
// trecho); a voz de verdade (Piper baixado) fica em speech-real.test.ts (opcional).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Apollo, startSite, tempProfile, waitFor, type Cdp, type TestSite } from './harness';

let site: TestSite;
let app: Apollo;
let main: Cdp;
let profile: ReturnType<typeof tempProfile>;

beforeAll(async () => {
  site = await startSite();
  profile = tempProfile();
  app = await Apollo.launch(profile.dir, { APOLLO_TEST_FAKE_TTS: '1', APOLLO_TEST_HOOKS: '1' });
  main = await app.main();
});
afterAll(async () => {
  await app?.quit();
  await site?.close();
  profile?.cleanup();
});

const ui = <T>(expr: string) => app.ui.eval<T>(expr);
/** Trechos da leitura em andamento (do processo principal). */
const sentences = () => main.eval<string[] | null>(`globalThis.__apolloTest.browser.speech.run?.opts.sentences ?? null`);
const open = async (path: string) => {
  await app.send({ type: 'tab:navigate', url: `${site.url}${path}` });
  await app.until((x) => app.activeTab(x).url === `${site.url}${path}` && !app.activeTab(x).loading && app.activeTab(x).live, path);
};

describe('leitura em voz alta', () => {
  it('artigo: lê o título e os parágrafos (sem menu, anúncio nem rodapé), trecho após trecho', async () => {
    await open('/article');
    expect(await ui<boolean>(`document.getElementById('speech-btn').hidden`)).toBe(false);
    await app.ui.mouseClick('#speech-btn');
    const s = await app.until((x) => x.speech?.status === 'playing', 'lendo');
    expect(s.speech).toMatchObject({ voice: 'Faber (português do Brasil)', rate: 1 });
    // Regressão (instável no CI): com a voz falsa o título dura menos de 0,1 s e a leitura já
    // podia estar no trecho 2 quando o estado era lido. O primeiro trecho vem da lista.
    const all = (await sentences())!;
    expect(all[0]).toBe('Limites e derivadas');
    expect(all.length).toBe(s.speech!.total);
    expect(all.some((t) => t.startsWith('Parágrafo 12.'))).toBe(true);
    expect(all.join(' ')).not.toMatch(/COMPRE AGORA|Rodapé|Esportes|INVADIU/);
    expect(await ui<boolean>(`document.getElementById('speech-bar').hidden`)).toBe(false);
    expect(await ui<string>(`document.getElementById('speech-pos').textContent`)).toMatch(/^Trecho \d+ de \d+$/);
    // A UI toca o áudio e avisa quando acabou: a leitura anda sozinha.
    await app.until((x) => (x.speech?.index ?? 0) >= 2, 'andou dois trechos', 15_000);
  });

  it('pausar, continuar, pular e mudar a velocidade pela barra', async () => {
    await app.ui.mouseClick('#speech-play');
    const paused = await app.until((x) => x.speech?.status === 'paused', 'pausada');
    await new Promise((r) => setTimeout(r, 1500));
    expect((await app.state()).speech!.index).toBe(paused.speech!.index); // parada de verdade
    expect(await ui<string>(`document.getElementById('speech-play').title`)).toBe('Continuar');
    await app.ui.mouseClick('#speech-play');
    await app.until((x) => x.speech?.status === 'playing', 'continuando');

    const at = (await app.state()).speech!.index;
    await app.ui.mouseClick('#speech-next');
    await app.until((x) => x.speech!.index > at, 'pulou para a frente');
    const now = (await app.state()).speech!.index;
    await app.ui.mouseClick('#speech-prev');
    await app.until((x) => x.speech!.index < now, 'voltou');

    await ui(`(() => { const s = document.getElementById('speech-rate'); s.value = '1.5'; s.dispatchEvent(new Event('change')); return true; })()`);
    const r = await app.until((x) => x.speech?.rate === 1.5, 'mais rápida');
    expect(r.settings.speech.rate).toBe(1.5); // vira o padrão das próximas leituras
  });

  it('parar pelo ✕ esconde a barra; o botão volta a "ler"', async () => {
    await app.ui.mouseClick('#speech-stop');
    await app.until((x) => x.speech === null, 'parada');
    expect(await ui<boolean>(`document.getElementById('speech-bar').hidden`)).toBe(true);
    expect(await ui<string>(`document.getElementById('speech-btn').title`)).toBe('Ler em voz alta (Ctrl+Shift+U)');
  });

  it('texto selecionado: lê só a seleção (Ctrl+Shift+U); de novo, para', async () => {
    await open('/find');
    const page = await app.page(`${site.url}/find`);
    await page.eval(`(() => { const r = document.createRange(); r.selectNodeContents(document.querySelector('p')); getSelection().removeAllRanges(); getSelection().addRange(r); return true; })()`);
    page.close();
    await main.eval(`globalThis.__apolloTest.browser.runShortcut('speech'); true`);
    await app.until((x) => x.speech !== null, 'lendo a seleção');
    // O estado "lendo" chega antes de a leitura guardar as frases (instável em paralelo).
    expect(await waitFor(() => sentences(), 'frases da seleção')).toEqual(['Cálculo I, cálculo II e CÁLCULO III.']);
    await main.eval(`globalThis.__apolloTest.browser.runShortcut('speech'); true`);
    await app.until((x) => x.speech === null, 'parou');
  });

  it('botão direito no trecho → "Ler o trecho em voz alta"', async () => {
    const page = await app.page(`${site.url}/find`);
    await page.eval(`(() => { const r = document.createRange(); r.selectNodeContents(document.querySelectorAll('p')[1]); getSelection().removeAllRanges(); getSelection().addRange(r); return true; })()`);
    await main.eval(`(() => { const b = globalThis.__apolloTest.browser; b.lastPageMenu = null; globalThis.__started = [];
      const start = b.speech.start.bind(b.speech); b.speech.start = (o) => { globalThis.__started.push(o.sentences); start(o); }; return true; })()`);
    await page.mouseClick('p + p', 'right'); // em cima da seleção (fora dela, o clique a desfaz)
    await waitFor(() => main.eval<boolean>(`Boolean(globalThis.__apolloTest.browser.lastPageMenu)`), 'menu');
    expect(await main.eval<boolean>(`globalThis.__apolloTest.browser.lastPageMenu.run('Ler o trecho em voz alta')`)).toBe(true);
    page.close();
    // Trecho curto: a leitura pode acabar antes de um estado ser lido; o que começou fica anotado.
    await waitFor(() => main.eval<boolean>(`globalThis.__started?.length > 0`), 'começou');
    expect(await main.eval<string[][]>(`globalThis.__started`)).toEqual([['Álgebra linear.']]);
  });

  it('lê até o fim e para sozinha', async () => {
    await app.until((x) => x.speech === null, 'terminou', 15_000);
  });

  it('página em inglês: voz em inglês', async () => {
    await open('/ingles');
    await app.send({ type: 'speech:start' });
    const s = await app.until((x) => x.speech !== null, 'lendo');
    expect(s.speech!.voice).toBe('LJSpeech (inglês)');
    expect(s.speech!.rate).toBe(1.5); // a velocidade escolhida antes
  });

  it('a voz escolhida nas configurações vale para qualquer página', async () => {
    await app.send({ type: 'speech:stop' });
    await app.send({ type: 'settings:speech', voice: 'es_ES-davefx-medium', rate: 1 });
    await app.until((x) => x.settings.speech.voice === 'es_ES-davefx-medium', 'voz salva');
    await app.send({ type: 'speech:start' });
    expect((await app.until((x) => x.speech !== null, 'lendo')).speech!.voice).toBe('Davefx (espanhol)');
    await app.send({ type: 'settings:speech', voice: 'auto', rate: 1 });
  });

  it('em outra aba: a barra continua e oferece "Ir para a aba"; navegar na aba lida para a leitura', async () => {
    const readTab = (await app.state()).activeTabId!;
    await app.send({ type: 'tab:new' });
    await app.until((x) => x.activeTabId !== readTab, 'aba nova');
    expect(await ui<boolean>(`document.getElementById('speech-tab').hidden`)).toBe(false);
    await app.ui.mouseClick('#speech-tab');
    await app.until((x) => x.activeTabId === readTab, 'voltou para a aba lida');
    await open('/portugues');
    await app.until((x) => x.speech === null, 'parou ao navegar');
  });

  it('fechar a aba lida para a leitura', async () => {
    await app.send({ type: 'speech:start' });
    const s = await app.until((x) => x.speech !== null, 'lendo');
    await app.send({ type: 'tab:close', tabId: s.speech!.tabId });
    await app.until((x) => x.speech === null, 'parou ao fechar');
  });

  it('excluir o workspace da aba lida para a leitura', async () => {
    await app.send({ type: 'workspace:create', name: 'Outro', color: '#7c5cff', home: 'apollo://home' });
    const s0 = await app.until((x) => x.workspaces.some((w) => w.name === 'Outro') && x.activeWorkspaceId === x.workspaces.find((w) => w.name === 'Outro')!.id, 'workspace novo');
    const ws = s0.activeWorkspaceId;
    await open('/article');
    await app.send({ type: 'speech:start' });
    await app.until((x) => x.speech !== null, 'lendo');
    await app.send({ type: 'workspace:delete', workspaceId: ws });
    await app.until((x) => x.speech === null && !x.workspaces.some((w) => w.id === ws), 'parou com o workspace');
  });

  it('configurações: vozes com licença, nada baixado (voz falsa)', async () => {
    await app.ui.mouseClick('#settings-btn');
    await waitFor(() => ui<boolean>(`!document.getElementById('settings-page').hidden`), 'configurações');
    await app.ui.mouseClick('#settings-nav button[data-section="languages"]');
    const s = await app.state();
    expect(s.settings.speech.voices.map((v) => v.license)).toEqual(['CC0', 'domínio público', 'CC0']);
    expect(s.settings.speech.mb).toBe(0);
    expect(await ui<number>(`document.getElementById('speech-voice').options.length`)).toBe(4);
    expect(await ui<string>(`document.getElementById('speech-voices').textContent`)).toBe('Nenhuma voz baixada.');
  });
});
