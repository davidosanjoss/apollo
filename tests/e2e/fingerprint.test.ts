// Proteção contra impressão digital: canvas, WebGL, áudio e núcleos com ruído por site.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Apollo, startSite, tempProfile, type Cdp, type TestSite } from './harness';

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

async function open(base: string, title: string): Promise<Cdp> {
  await app.send({ type: 'tab:navigate', url: `${base}/page?title=${title}` });
  await app.until((s) => app.activeTab(s).title === title && !app.activeTab(s).loading, title);
  return app.page(`${base}/page?title=${title}`);
}

// O que um script de fingerprint faz: desenha texto e formas e lê de volta.
const CANVAS = `(() => { const c = document.createElement('canvas'); c.width = 240; c.height = 60;
  const x = c.getContext('2d'); x.textBaseline = 'top'; x.font = '16px Arial'; x.fillStyle = '#f60'; x.fillRect(100, 1, 62, 20);
  x.fillStyle = '#069'; x.fillText('Apollo fingerprint 😃', 2, 15); x.fillStyle = 'rgba(102,204,0,0.7)'; x.fillText('Apollo fingerprint 😃', 4, 17);
  const url = c.toDataURL(); const again = c.toDataURL();
  const d = x.getImageData(0, 0, 240, 60).data; let sum = 0; for (let i = 0; i < d.length; i++) sum = (sum * 31 + d[i]) >>> 0;
  return { url, stable: url === again, sum }; })()`;

describe('impressão digital', () => {
  it('canvas: diferente por site, estável na visita, sem cara de função trocada', async () => {
    const a = await open(site.url, 'FpA');
    const ra = await a.eval<{ url: string; stable: boolean; sum: number }>(CANVAS);
    expect(ra.stable).toBe(true);
    expect(await a.eval<string>('HTMLCanvasElement.prototype.toDataURL.toString()')).toBe('function toDataURL() { [native code] }');
    const cores = await a.eval<number>('navigator.hardwareConcurrency');
    expect(cores).toBeGreaterThanOrEqual(1);
    a.close();

    const b = await open(site.thirdParty, 'FpB'); // localhost: outro site, outra semente
    const rb = await b.eval<{ url: string; sum: number }>(CANVAS);
    expect(rb.url).not.toBe(ra.url);
    expect(rb.sum).not.toBe(ra.sum);
    b.close();
  });

  it('desligada no site: o canvas volta a ser o real (igual nos dois sites)', async () => {
    const a = await open(site.url, 'RealA');
    await app.send({ type: 'privacy:set', scope: 'site', feature: 'fingerprinting', enabled: false });
    await app.until((s) => s.sitePrivacy?.toggles.fingerprinting === false && !app.activeTab(s).loading, 'regra');
    a.close();
    const a2 = await app.page(`${site.url}/page?title=RealA`);
    const real = await a2.eval<{ url: string }>(CANVAS);
    expect(await a2.eval<string>('HTMLCanvasElement.prototype.toDataURL.name')).toBe('toDataURL');
    a2.close();
    // Sem ruído, o mesmo desenho em outro processo dá a mesma imagem; com ruído (localhost), não.
    const b = await open(site.thirdParty, 'RealB');
    expect((await b.eval<{ url: string }>(CANVAS)).url).not.toBe(real.url);
    b.close();
    const a3 = await open(site.url, 'RealC');
    expect((await a3.eval<{ url: string }>(CANVAS)).url).toBe(real.url);
    a3.close();
  });

  it('o ruído é invisível: no máximo ±1 em poucos pixels', async () => {
    const b = await open(site.thirdParty, 'Ruido');
    const r = await b.eval<{ changed: number; maxDiff: number; total: number }>(`(() => { const c = document.createElement('canvas');
      c.width = 100; c.height = 100; const x = c.getContext('2d'); x.fillStyle = 'rgb(18,52,86)'; x.fillRect(0, 0, 100, 100);
      const d = x.getImageData(0, 0, 100, 100).data; let changed = 0, maxDiff = 0;
      for (let i = 0; i < d.length; i += 4) { const diff = Math.max(Math.abs(d[i] - 18), Math.abs(d[i + 1] - 52), Math.abs(d[i + 2] - 86));
        if (diff) changed++; maxDiff = Math.max(maxDiff, diff); }
      return { changed, maxDiff, total: d.length / 4 }; })()`);
    expect(r.maxDiff).toBe(1);
    expect(r.changed).toBeGreaterThan(0);
    expect(r.changed / r.total).toBeLessThan(0.06);
    b.close();
  });
});
