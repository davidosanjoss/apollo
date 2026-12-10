// Proxy por workspace: configurado no diálogo do workspace, com senha (cifrada), aplicado na
// hora só naquele workspace; "Salvar e testar" mostra o IP visto pelos sites.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Apollo, startProxy, startSite, tempProfile, waitFor, type TestSite } from './harness';

let site: TestSite;
let proxy: Awaited<ReturnType<typeof startProxy>>;
let app: Apollo;
let profile: ReturnType<typeof tempProfile>;

beforeAll(async () => {
  site = await startSite();
  proxy = await startProxy('ana', 's3nha');
  profile = tempProfile();
  app = await Apollo.launch(profile.dir, { APOLLO_TEST_PROXY_TEST_URL: 'http://trace.example/cdn-cgi/trace' });
});
afterAll(async () => {
  await app?.quit();
  await proxy?.close();
  await site?.close();
  profile?.cleanup();
});

const ui = <T>(expr: string) => app.ui.eval<T>(expr);

/** Botão direito no workspace ativo (barra lateral) abre o diálogo dele. */
async function openDialog() {
  const s = await app.state();
  const i = s.workspaces.findIndex((w) => w.id === s.activeWorkspaceId);
  await ui(`(document.querySelectorAll('#workspace-list > button')[${i}]
    .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })), true)`);
}

describe('proxy por workspace', () => {
  it('diálogo do workspace: proxy HTTP com senha → páginas passam por ele; "testar" mostra o IP', async () => {
    const s0 = await app.state();
    const ws = s0.workspaces.find((w) => w.id === s0.activeWorkspaceId)!;
    expect(ws.proxy).toBeNull(); // padrão: proxy do sistema
    await app.send({ type: 'workspace:proxy', workspaceId: ws.id,
      proxy: { scheme: 'http', host: '127.0.0.1', port: proxy.port, bypass: '', username: 'ana' }, password: 's3nha' });
    const s1 = await app.until((x) => x.workspaces.find((w) => w.id === ws.id)!.proxy?.hasPassword === true, 'proxy salvo');
    // A senha nunca vem para a interface.
    expect(JSON.stringify(s1)).not.toContain('s3nha');

    await app.send({ type: 'tab:navigate', url: 'http://pelo-proxy.example/pagina?title=ViaProxy' });
    await app.until((x) => app.activeTab(x).title === 'ViaProxy' && !app.activeTab(x).loading, 'página pelo proxy');
    expect(proxy.seen).toContain('http://pelo-proxy.example/pagina?title=ViaProxy');

    // localhost/127.0.0.1 nunca passam pelo proxy.
    await app.send({ type: 'tab:navigate', url: `${site.url}/page?title=Direto` });
    await app.until((x) => app.activeTab(x).title === 'Direto' && !app.activeTab(x).loading, 'página local');
    expect(proxy.seen.some((u) => u.includes('title=Direto'))).toBe(false);

    await app.send({ type: 'workspace:proxy-test', workspaceId: ws.id });
    const t = await app.until((x) => x.proxyTest?.status === 'ok', 'teste do proxy');
    expect(t.proxyTest).toMatchObject({ ip: '203.0.113.5', country: 'BR' });
  });

  // Regressão: o Chromium guardava a senha que funcionou e seguia usando-a depois da troca.
  it('senha errada: o proxy recusa sem laço infinito de tentativas', { timeout: 40_000 }, async () => {
    const s = await app.state();
    await app.send({ type: 'workspace:proxy', workspaceId: s.activeWorkspaceId,
      proxy: { scheme: 'http', host: '127.0.0.1', port: proxy.port, bypass: '', username: 'ana' }, password: 'errada' });
    const before = proxy.authFailures();
    await app.send({ type: 'workspace:proxy-test', workspaceId: s.activeWorkspaceId });
    // O Chromium tenta algumas vezes antes de desistir (uns 10 s).
    const r = await app.until((x) => x.proxyTest?.status === 'error', 'teste falhou', 25_000);
    expect(r.proxyTest?.error).toBe('O proxy recusou o usuário e a senha.');
    expect(proxy.authFailures() - before).toBeLessThanOrEqual(4);
  });

  it('formulário: campos aparecem só para proxy fixo; servidor sem porta não salva', async () => {
    const s = await app.state();
    await openDialog();
    await waitFor(() => ui<boolean>(`document.getElementById('ws-dialog').open`), 'diálogo do workspace');
    expect(await ui<string>(`document.getElementById('ws-proxy-scheme').value`)).toBe('http');
    expect(await ui<boolean>(`document.getElementById('ws-proxy-fields').hidden`)).toBe(false);
    expect(await ui<string>(`document.getElementById('ws-proxy-pass').placeholder`)).toContain('guardada');
    // Regressão: o resultado do teste anterior ("recusou o usuário e a senha") reaparecia no
    // formulário reaberto e cobria a mensagem nova.
    await app.send({ type: 'tab:focus' }); // qualquer atualização do estado
    await app.state();
    expect(await ui<string>(`document.getElementById('ws-proxy-result').textContent`)).toBe('');
    await ui(`(() => { const sel = document.getElementById('ws-proxy-scheme'); sel.value = 'direct'; sel.dispatchEvent(new Event('change')); return true; })()`);
    expect(await ui<boolean>(`document.getElementById('ws-proxy-fields').hidden`)).toBe(true);
    await ui(`(() => { const sel = document.getElementById('ws-proxy-scheme'); sel.value = 'socks5'; sel.dispatchEvent(new Event('change'));
      document.getElementById('ws-proxy-port').value = ''; document.getElementById('ws-form').requestSubmit(); return true; })()`);
    expect(await ui<boolean>(`document.getElementById('ws-dialog').open`)).toBe(true);
    expect(await ui<string>(`document.getElementById('ws-proxy-result').textContent`)).toContain('porta');
    // Voltar ao proxy do sistema pelo formulário.
    await ui(`(() => { const sel = document.getElementById('ws-proxy-scheme'); sel.value = ''; sel.dispatchEvent(new Event('change'));
      document.getElementById('ws-form').requestSubmit(); return true; })()`);
    await app.until((x) => x.workspaces.find((w) => w.id === s.activeWorkspaceId)!.proxy === null, 'sem proxy');
  });
});
