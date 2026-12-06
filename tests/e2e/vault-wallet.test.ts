// Cartão e endereço do Bitwarden: menu da chave e botão direito; preenche a loja; copiar número.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FIXTURE_PASSWORD, makeFixture } from '../fixtures/bitwarden';
import { Apollo, startFakeBitwarden, startSite, tempProfile, waitFor, type Cdp, type TestSite } from './harness';

let site: TestSite;
let bw: Awaited<ReturnType<typeof startFakeBitwarden>>;
let app: Apollo;
let profile: ReturnType<typeof tempProfile>;
let main: Cdp;
let page: Cdp;

beforeAll(async () => {
  site = await startSite();
  const fx = await makeFixture([], {
    cards: [{ name: 'Nubank', cardholderName: 'ANA M SOUZA', brand: 'Mastercard', number: '5555 4444 3333 1234', expMonth: '7', expYear: '2030', code: '321' }],
    identities: [{ name: 'Casa', firstName: 'Ana', lastName: 'Souza', ssn: '123.456.789-09', postalCode: '50050-000',
      address1: 'Rua do Sol, 100', address3: 'Boa Vista', city: 'Recife', state: 'PE' }],
  });
  bw = await startFakeBitwarden('segredo', fx.token, fx.sync);
  profile = tempProfile();
  app = await Apollo.launch(profile.dir, { APOLLO_TEST_HOOKS: '1' });
  main = await app.main();
  await app.send({ type: 'vault:connect', server: bw.url, clientId: 'user.1', clientSecret: 'segredo', password: FIXTURE_PASSWORD });
  await app.until((s) => s.vault.status === 'unlocked', 'cofre aberto', 15_000);
  await app.send({ type: 'tab:navigate', url: `${site.url}/checkout` });
  await app.until((s) => app.activeTab(s).title === 'Pagamento' && !app.activeTab(s).loading, 'loja');
  page = await app.page(`${site.url}/checkout`);
});
afterAll(async () => {
  await app?.quit();
  await bw?.close();
  await site?.close();
  profile?.cleanup();
});

const value = (id: string) => page.eval<string>(`document.getElementById(${JSON.stringify(id)}).value`);
const menuLabels = () => main.eval<string[]>(`(() => { const out = []; const walk = (items) => { for (const i of items) { if (i.label) out.push(i.label); if (i.submenu) walk(i.submenu); } };
  walk(globalThis.__apolloTest.browser.lastMenu); return out; })()`);
const clickMenu = (label: string) => main.eval<boolean>(`(() => { const find = (items) => { for (const i of items) { if (i.label === ${JSON.stringify(label)}) return i;
  const s = i.submenu && find(i.submenu); if (s) return s; } }; const it = find(globalThis.__apolloTest.browser.lastMenu); if (!it || it.enabled === false) return false; it.click(); return true; })()`);

describe('cartão e endereço do Bitwarden', () => {
  it('menu da chave: cartão com bandeira e final, endereço com resumo (sem número nem código)', async () => {
    await app.send({ type: 'vault:menu', x: 10, y: 10 });
    await waitFor(async () => (await menuLabels()).includes('Nubank — Mastercard •••• 1234'), 'cartão no menu');
    const labels = await menuLabels();
    expect(labels).toContain('Preencher: Casa — Ana Souza · Recife/PE');
    expect(labels.join(' ')).not.toMatch(/5555|321/);
  });

  it('preencher o endereço: nome, CPF, CEP, rua, bairro, cidade e UF; o cartão fica vazio', async () => {
    expect(await clickMenu('Preencher: Casa — Ana Souza · Recife/PE')).toBe(true);
    await waitFor(async () => (await value('cep')) === '50050-000', 'endereço preenchido');
    expect(await Promise.all(['nome', 'cpf', 'rua', 'bairro', 'cidade', 'uf'].map(value)))
      .toEqual(['Ana Souza', '123.456.789-09', 'Rua do Sol, 100', 'Boa Vista', 'Recife', 'PE']);
    expect(await value('num')).toBe('');
  });

  it('botão direito num campo → "cartão ou endereço…" → preencher o cartão', async () => {
    await main.eval(`globalThis.__apolloTest.browser.lastPageMenu = null; true`);
    await page.mouseClick('#num', 'right');
    await waitFor(() => main.eval<boolean>(`Boolean(globalThis.__apolloTest.browser.lastPageMenu)`), 'menu da página');
    expect(await main.eval<boolean>(`globalThis.__apolloTest.browser.lastPageMenu.run('Bitwarden: cartão ou endereço…')`)).toBe(true);
    await waitFor(async () => (await menuLabels()).includes('Nubank — Mastercard •••• 1234'), 'menu de cartões');
    expect(await clickMenu('Preencher')).toBe(true);
    await waitFor(async () => (await value('num')) === '5555444433331234', 'cartão preenchido');
    expect(await Promise.all(['titular', 'validade', 'cvv'].map(value))).toEqual(['ANA M SOUZA', '07/30', '321']);
  });

  it('copiar o número do cartão (vai para a área de transferência, sem espaços)', async () => {
    await app.send({ type: 'vault:copy', itemId: 'card-0', what: 'card-number' });
    await waitFor(async () => (await main.eval<string>('globalThis.__apolloTest.clipboard()')) === '5555444433331234', 'número copiado');
  });

  it('cofre bloqueado: não preenche', async () => {
    await page.eval(`document.getElementById('cvv').value = ''; true`);
    await app.send({ type: 'vault:lock' });
    await app.until((s) => s.vault.status === 'locked', 'bloqueado');
    await app.send({ type: 'vault:fill-card', itemId: 'card-0' });
    await new Promise((r) => setTimeout(r, 400));
    expect(await value('cvv')).toBe('');
  });

  it('janela da chave (no visual novo, por cima da página): cartão com "Preencher" de verdade', async () => {
    if ((await app.state()).vault.status !== 'unlocked') {
      await app.send({ type: 'vault:unlock', password: FIXTURE_PASSWORD });
      await app.until((x) => x.vault.status === 'unlocked', 'desbloqueado', 15_000);
    }
    await page.eval(`document.getElementById('num').value = ''; true`);
    await app.ui.eval(`(() => { const b = document.getElementById('key-btn'); b.hidden = false; return true; })()`);
    await app.ui.mouseClick('#key-btn');
    const sheet = await app.page('apollo://sheet/index.html?vault');
    await waitFor(() => main.eval<boolean>('Boolean(globalThis.__apolloTest.browser.vaultSheet.bounds)'), 'janela aberta');
    const rows = await waitFor(async () => {
      const r = await sheet.eval<string[]>(`[...document.querySelectorAll('.row')].map((r) => r.textContent)`);
      return r.length ? r : null;
    }, 'linhas');
    expect(rows.some((r) => r.includes("Nubank") && r.includes("Mastercard •••• 1234"))).toBe(true);
    expect(await sheet.eval<string>(`document.querySelector('.ttl span').textContent`)).toMatch(/desbloqueado$/);
    expect(rows.join(' ')).not.toMatch(/5555|321/);
    const key = await sheet.eval<string>(`[...document.querySelectorAll('.row')].find((r) => r.textContent.includes('Nubank')).dataset.key`);
    await sheet.mouseClick(`.row[data-key="${key}"] .act.primary`);
    await waitFor(async () => (await value('num')).replace(/\D/g, '') === '5555444433331234', 'cartão preenchido pela janela');
    expect(await main.eval<boolean>('globalThis.__apolloTest.browser.vaultSheet.isOpen')).toBe(false);
  });
});
