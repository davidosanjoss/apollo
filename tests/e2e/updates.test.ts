// Versão nova (janela com as notas) e novidades depois de atualizar, contra uma API de
// releases falsa (no lugar da do GitHub).
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Apollo, tempProfile, waitFor, type Cdp } from './harness';

let app: Apollo;
let profile: ReturnType<typeof tempProfile>;
let api: http.Server;
let apiUrl: string;
let main: Cdp;
let current = '';
const calls: string[] = [];
/** A API responde 403 (limite de consultas esgotado, como o GitHub sem login). */
let limited = false;

const NOTES = '### Adicionado\n- **Barra de favoritos** com pastas\n- Janela de histórico\n\n### Corrigido\n- <script>alert(1)</script>Vídeo em tela cheia'
  + '\n\n### Desempenho\n\n| Medida | Resultado |\n|---|---:|\n| Abrir o Apollo | 388.7 ms |\n\n- Abas\n  - congelar\n\n[Detalhes](https://example.com/x) e [ruim](javascript:alert(1))';

beforeAll(async () => {
  api = http.createServer((req, res) => {
    calls.push(req.url ?? '');
    const json = (body: object) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (limited && req.url?.startsWith('/releases/')) {
      res.writeHead(403, { 'content-type': 'application/json', 'x-ratelimit-remaining': '0' });
      return res.end(JSON.stringify({ message: 'API rate limit exceeded' }));
    }
    if (req.url === '/mirror/latest.yml') { res.writeHead(200, { 'content-type': 'text/yaml' }); return res.end("version: 99.1.0\nfiles:\n  - url: x.exe\n"); }
    if (req.url === '/mirror/v99.1.0/CHANGELOG.md') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      return res.end('# Changelog\n\n## [Não lançado]\n\n## [99.1.0] - 2026-12-10\n\n### Corrigido\n- Pelo espelho\n\n## [99.0.0]\n\n- Antiga\n');
    }
    if (req.url === '/releases/latest') return json({ tag_name: 'v99.0.0', body: NOTES, html_url: 'https://phishing.example/x' });
    if (req.url?.startsWith('/releases/tags/v')) return json({ tag_name: req.url.split('/').pop(), body: '### Adicionado\n- Coisa nova', html_url: `${apiUrl}/r` });
    res.writeHead(404).end();
  });
  await new Promise<void>((r) => api.listen(0, '127.0.0.1', r));
  apiUrl = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
  profile = tempProfile();
  app = await launch();
  current = (await app.state()).updateAbout.version;
});
afterAll(async () => {
  await app?.quit();
  api?.close();
  profile?.cleanup();
});

async function launch() {
  const a = await Apollo.launch(profile.dir, { APOLLO_UPDATES_API: apiUrl, APOLLO_TEST_UPDATE_DELAY_MS: '300', APOLLO_TEST_HOOKS: '1' });
  main = await a.main();
  return a;
}
const ui = <T>(js: string) => app.ui.eval<T>(js);
const dialogOpen = () => ui<boolean>(`document.getElementById('update-dialog').open`);

describe('versão nova', () => {
  it('janela com as notas (só texto) e o link para baixar', async () => {
    await waitFor(dialogOpen, 'janela de versão nova');
    expect(await ui<string>(`document.getElementById('update-dialog-title').textContent`)).toBe('Apollo 99.0.0 disponível');
    expect(await ui<string[]>(`[...document.querySelectorAll('#update-notes > h4, #update-notes > ul > li')].map((e) => e.textContent)`))
      .toEqual(['Adicionado', 'Barra de favoritos com pastas', 'Janela de histórico', 'Corrigido', 'Vídeo em tela cheia', 'Desempenho', 'Abascongelar']);
    expect(await ui<number>(`document.querySelectorAll('#update-notes script, #update-notes b').length`)).toBe(0);
    // Regressão: o markdown vinha como texto cru (tabela em linhas de "|", sublista achatada, negrito sumido).
    expect(await ui<unknown>(`(() => { const n = document.getElementById('update-notes');
      const td = n.querySelectorAll('table tbody td');
      return { strong: n.querySelector('li strong')?.textContent, th: [...n.querySelectorAll('table th')].map((e) => e.textContent),
        td: [...td].map((e) => e.textContent), right: td[1]?.style.textAlign, nested: n.querySelector('ul > li > ul > li')?.textContent,
        pipes: n.textContent.includes('|'), links: [...n.querySelectorAll('a')].map((a) => a.href) }; })()`)).toEqual({
      strong: 'Barra de favoritos', th: ['Medida', 'Resultado'], td: ['Abrir o Apollo', '388.7 ms'], right: 'right', nested: 'congelar',
      pipes: false, links: ['https://example.com/x'],
    });
    // Esta cópia não se instala sozinha: botão abre a página (e nunca um link de fora do repositório).
    expect(await ui<string>(`document.getElementById('update-go').textContent`)).toBe('Abrir a página de download');
    const s = await app.state();
    expect(s.updateNotice!.url).toBe(`https://github.com/davidosanjoss/apollo/releases/tag/v99.0.0`);
    expect(s.updateAbout.latest).toBe('99.0.0');
  });

  it('"Pular esta versão": não volta nem depois de reiniciar', async () => {
    await app.ui.mouseClick('#update-skip');
    await app.until((s) => s.updateNotice === null, 'fechou');
    await app.quit();
    app = await launch();
    await waitFor(async () => calls.filter((c) => c === '/releases/latest').length >= 2, 'verificou de novo');
    await new Promise((r) => setTimeout(r, 500));
    expect(await dialogOpen()).toBe(false);
  });

  it('"Verificar atualizações" (Configurações → Sobre) mostra mesmo a versão pulada', async () => {
    await app.ui.mouseClick('#settings-btn');
    await app.ui.mouseClick('#settings-nav button[data-section="about"]');
    await waitFor(async () => (await ui<string>(`document.getElementById('about-status').textContent`)).includes('99.0.0'), 'status');
    await app.ui.mouseClick('#about-check');
    await waitFor(dialogOpen, 'janela de novo');
    await app.ui.mouseClick('#update-dismiss'); // "Depois"
    await app.until((s) => s.updateNotice === null, 'fechou');
  });
});

describe('novidades depois de atualizar', () => {
  it('na primeira abertura de uma versão nova, mostra o que mudou (uma vez)', async () => {
    await main.eval(`globalThis.__apolloTest.browser.store.setKv('last-version', '0.0.1'); true`); // "estava" numa versão antiga
    await app.quit();
    app = await launch();
    await waitFor(dialogOpen, 'novidades');
    // A janela de versão nova (99.0.0, pulada) pode chegar depois; as novidades vêm primeiro.
    expect(await ui<string>(`document.getElementById('update-dialog-title').textContent`)).toBe(`Novidades do Apollo ${current}`);
    expect(await ui<string[]>(`[...document.querySelectorAll('#update-notes li')].map((e) => e.textContent)`)).toEqual(['Coisa nova']);
    expect(calls).toContain(`/releases/tags/v${current}`);
    await app.ui.mouseClick('#update-dismiss');
    await app.quit();
    app = await launch();
    await new Promise((r) => setTimeout(r, 1000));
    expect(await dialogOpen()).toBe(false); // só uma vez
  });
});

describe('instalado pelo AUR', () => {
  it('a janela de versão nova manda atualizar pelo gerenciador de pacotes (sem botão de download)', async () => {
    await app.quit();
    const profile2 = tempProfile();
    app = await Apollo.launch(profile2.dir, { APOLLO_UPDATES_API: apiUrl, APOLLO_TEST_UPDATE_DELAY_MS: '300', APOLLO_TEST_PACKAGE_TYPE: 'aur' });
    try {
      await waitFor(dialogOpen, 'janela de versão nova');
      expect(await ui<string>(`document.getElementById('update-dialog-sub').textContent`)).toContain('gerenciador de pacotes');
      expect(await ui<boolean>(`document.getElementById('update-go').hidden`)).toBe(true);
    } finally {
      await app.quit();
      profile2.cleanup();
    }
  });
});

describe('limite de consultas da API do GitHub', () => {
  // Regressão: com o limite de 60 consultas por hora esgotado (403), "Verificar atualizações"
  // dizia "sem conexão?" e não achava a versão nova.
  it('com a API em 403, a versão e as notas vêm do manifesto e do CHANGELOG', async () => {
    limited = true;
    const profile3 = tempProfile();
    app = await Apollo.launch(profile3.dir, { APOLLO_UPDATES_API: apiUrl, APOLLO_TEST_UPDATE_DELAY_MS: '300', APOLLO_TEST_HOOKS: '1' });
    try {
      await waitFor(dialogOpen, 'janela de versão nova');
      expect(await ui<string>(`document.getElementById('update-dialog-title').textContent`)).toBe('Apollo 99.1.0 disponível');
      expect(await ui<string[]>(`[...document.querySelectorAll('#update-notes h4, #update-notes li')].map((e) => e.textContent)`)).toEqual(['Corrigido', 'Pelo espelho']);
      const s = await app.state();
      expect(s.updateAbout.failed).toBe(false);
      expect(s.updateNotice!.url).toBe('https://github.com/davidosanjoss/apollo/releases/tag/v99.1.0');
      expect(calls).toContain('/mirror/latest.yml');
    } finally {
      limited = false;
      await app.quit();
      profile3.cleanup();
    }
  });
});
