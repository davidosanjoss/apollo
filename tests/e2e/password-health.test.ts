// Saúde das senhas: fracas, repetidas e vazadas (cofre e serviço de vazamentos falsos).
import http from 'node:http';
import type net from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sha1Hex } from '../../src/main/vault/health';
import { FIXTURE_PASSWORD, makeFixture } from '../fixtures/bitwarden';
import { Apollo, startFakeBitwarden, tempProfile, waitFor } from './harness';

const SECRET = 'segredo-da-api-xyz';
const LEAKED = 'Repetida#Forte9';
let bw: Awaited<ReturnType<typeof startFakeBitwarden>>;
let pwned: http.Server;
const asked: string[] = [];
let app: Apollo;
let profile: ReturnType<typeof tempProfile>;

beforeAll(async () => {
  const fx = await makeFixture([
    { name: 'Fórum', username: 'eu', password: '123456', uris: [{ uri: 'https://forum.example.com' }] },
    { name: 'Loja', username: 'eu@x', password: LEAKED, uris: [{ uri: 'https://loja.example.com' }] },
    { name: 'Banco', username: 'eu@x', password: LEAKED, uris: [{ uri: 'https://banco.example.com' }] },
    { name: 'Email', username: 'eu@x', password: 'xK9#mPq2$vL7', uris: [{ uri: 'https://mail.example.com' }] },
  ]);
  bw = await startFakeBitwarden(SECRET, fx.token, fx.sync);
  // Serviço de k-anonimato falso: só a senha LEAKED está "vazada".
  pwned = http.createServer((req, res) => {
    const prefix = (req.url ?? '').split('/').pop() ?? '';
    asked.push(prefix);
    const h = sha1Hex(LEAKED);
    res.end(h.startsWith(prefix) ? `${h.slice(5)}:7\r\n` : '');
  });
  await new Promise<void>((r) => pwned.listen(0, '127.0.0.1', r));
  const port = (pwned.address() as net.AddressInfo).port;
  profile = tempProfile();
  app = await Apollo.launch(profile.dir, { APOLLO_PWNED_API: `http://127.0.0.1:${port}/range/` });
  await app.send({ type: 'vault:connect', server: bw.url, clientId: 'user.1234-abcd', clientSecret: SECRET, password: FIXTURE_PASSWORD });
  await app.until((s) => s.vault.status === 'unlocked', 'desbloqueado', 15_000);
});
afterAll(async () => {
  await app?.quit();
  await bw?.close();
  pwned?.close();
  profile?.cleanup();
});

describe('saúde das senhas', () => {
  it('acha a fraca, as repetidas e as vazadas, sem a senha sair para a interface nem para o serviço', async () => {
    await app.ui.eval(`document.getElementById('settings-btn').click(); true`);
    await waitFor(() => app.ui.eval<boolean>(`!document.getElementById('health-run').disabled`), 'botão pronto');
    await app.ui.eval(`document.getElementById('health-run').click(); true`);
    const s = await app.until((x) => x.passwordHealth?.status === 'done', 'relatório', 15_000);
    const r = s.passwordHealth!;
    expect(r.total).toBe(4);
    expect(r.weak.map((i) => i.name)).toEqual(['Fórum']);
    expect(r.reused.map((g) => g.map((i) => i.name))).toEqual([['Banco', 'Loja']]);
    expect(r.breached.map((i) => [i.name, i.count])).toEqual([['Banco', 7], ['Loja', 7]]);
    expect(JSON.stringify(s)).not.toContain(LEAKED);
    // Cada senha diferente foi consultada uma vez, e só pelos 5 primeiros caracteres.
    expect(asked).toHaveLength(3);
    expect(asked.every((p) => /^[0-9A-F]{5}$/.test(p))).toBe(true);
    const text = await waitFor(() => app.ui.eval<string>(`document.getElementById('health-result').textContent`), 'lista na tela');
    expect(text).toContain('Vazadas (2)');
    expect(text).toContain('Repetidas (2)');
    expect(text).toContain('Fracas (1)');
    if (process.env.APOLLO_E2E_SHOT) {
      await app.ui.eval(`document.querySelector('.settings-nav [data-section="vault"], [data-section="vault"]').click(); document.getElementById('health-result').scrollIntoView(); true`);
      await new Promise((r) => setTimeout(r, 300));
      const shot = await app.ui.call<{ data: string }>('Page.captureScreenshot', { format: 'png' });
      (await import('node:fs')).writeFileSync(process.env.APOLLO_E2E_SHOT, Buffer.from(shot.data, 'base64'));
    }
  });

  it('com o cofre bloqueado o relatório some da tela', async () => {
    await app.send({ type: 'vault:lock' });
    const s = await app.until((x) => x.vault.status === 'locked', 'bloqueado');
    expect(s.passwordHealth).toBeNull();
    expect(await app.ui.eval<string>(`document.getElementById('health-result').textContent`)).toBe('');
  });
});
