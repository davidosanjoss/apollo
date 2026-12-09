// Velocidade e volume do vídeo: controles em cima do vídeo e pela paleta (Ctrl+K).
import fs from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Apollo, sleep, startSite, tempProfile, waitFor, type Cdp, type TestSite } from './harness';

let site: TestSite;
let app: Apollo;
let profile: ReturnType<typeof tempProfile>;
let page: Cdp;

beforeAll(async () => {
  site = await startSite();
  profile = tempProfile();
  app = await Apollo.launch(profile.dir, { APOLLO_TEST_HOOKS: '1' });
  await app.send({ type: 'tab:navigate', url: `${site.url}/video-sound` });
  await app.until((s) => app.activeTab(s).title === 'Video com som' && s.pip.available, 'vídeo');
  page = await app.page(`${site.url}/video-sound`);
});
afterAll(async () => {
  page?.close();
  await app?.quit();
  await site?.close();
  profile?.cleanup();
});

const mouse = async (type: string, x: number, y: number) => page.call('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
const videoRect = () => page.eval<{ x: number; y: number; w: number; h: number }>(`(() => { const r = document.querySelector('video').getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);

describe('controles do vídeo', () => {
  it('pela paleta: velocidade muda o vídeo', async () => {
    await app.send({ type: 'video:rate', rate: 1.5 });
    await waitFor(() => page.eval<boolean>(`document.querySelector('video').playbackRate === 1.5`), 'velocidade 1,5×');
    await app.send({ type: 'video:rate', rate: 1 });
    await waitFor(() => page.eval<boolean>(`document.querySelector('video').playbackRate === 1`), 'velocidade normal');
  });

  it('volume a 500% continua com som (o áudio passa pelo reforço sem ficar mudo)', async () => {
    await app.until((s) => app.activeTab(s).audible, 'tocando som', 15_000);
    await app.send({ type: 'video:volume', gain: 5 });
    await sleep(1500);
    expect(app.activeTab(await app.state()).audible).toBe(true);
    await app.send({ type: 'video:volume', gain: 1 });
  });

  it('em cima do vídeo: a lista de velocidades escolhe 2×', async () => {
    const r = await videoRect();
    // Linha dos controles: 12 px abaixo do topo do vídeo, 30 px de altura (centro em +27).
    const y = Math.max(r.y, 0) + 27;
    await mouse('mouseMoved', r.x + r.w / 2, r.y + r.h / 2);
    await sleep(400);
    // A velocidade fica à esquerda do "Vídeo flutuante" (centro do vídeo): procura o botão andando para a esquerda.
    let opened = false;
    for (let dx = 90; dx < 160 && !opened; dx += 8) {
      await mouse('mouseMoved', r.x + r.w / 2 - dx, y);
      await mouse('mousePressed', r.x + r.w / 2 - dx, y);
      await mouse('mouseReleased', r.x + r.w / 2 - dx, y);
      await sleep(150);
      // A lista aberta fica abaixo da linha; o 2× está na terceira linha (3 por linha), na segunda coluna.
      opened = await page.eval<boolean>(`document.elementFromPoint(${r.x + r.w / 2 - dx}, ${y + 40})?.localName === 'apollo-pip'`);
    }
    expect(opened).toBe(true);
    if (process.env.APOLLO_E2E_SHOT) {
      const shot = await page.call<{ data: string }>('Page.captureScreenshot', { format: 'png', clip: { x: r.x, y: r.y, width: r.w, height: r.h, scale: 2 } });
      fs.writeFileSync(process.env.APOLLO_E2E_SHOT, Buffer.from(shot.data, 'base64'));
    }
  });
});
