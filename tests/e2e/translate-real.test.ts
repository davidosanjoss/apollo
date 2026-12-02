// Tradução com o motor de verdade (Bergamot em WASM) e o modelo inglês → português baixado da
// internet (~22 MB). Opcional (internet e tempo): APOLLO_E2E_REAL_TRANSLATE=1 npm run test:e2e
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Apollo, startSite, tempProfile, type TestSite } from './harness';

const real = Boolean(process.env.APOLLO_E2E_REAL_TRANSLATE);
let site: TestSite;
let app: Apollo;
let profile: ReturnType<typeof tempProfile>;

beforeAll(async () => {
  if (!real) return;
  site = await startSite();
  profile = tempProfile();
  app = await Apollo.launch(profile.dir);
});
afterAll(async () => {
  await app?.quit();
  await site?.close();
  profile?.cleanup();
});

describe.skipIf(!real)('tradução com o motor de verdade', () => {
  it('baixa o modelo (conferido pelo hash) e traduz a página do inglês', { timeout: 240_000 }, async () => {
    await app.send({ type: 'tab:navigate', url: `${site.url}/ingles` });
    const s = await app.until((x) => x.translate !== null && !app.activeTab(x).loading, 'idioma detectado');
    expect(s.translate!.downloadMb).toBeGreaterThan(10);
    await app.send({ type: 'translate:page' });
    const done = await app.until((x) => x.translate?.status === 'translated' || x.translate?.status === 'error', 'traduzida', 200_000);
    expect(done.translate).toMatchObject({ status: 'translated', downloadMb: 0 });
    const page = await app.page(`${site.url}/ingles`);
    const t = await page.eval<string>(`document.getElementById('t').textContent`);
    expect(t).toMatch(/navegador/i);
    expect(t).toMatch(/rápido/i);
    page.close();
  });
});
