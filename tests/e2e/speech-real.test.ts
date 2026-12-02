// Leitura em voz alta com a voz de verdade (Piper em WASM numa thread) e os arquivos baixados da
// internet (~81 MB: dados do espeak-ng + voz pt-BR), conferidos pelo hash.
// Opcional (internet e tempo): APOLLO_E2E_REAL_TTS=1 npm run test:e2e
// Sem baixar de novo: APOLLO_E2E_VOICES_DIR=<pasta com os arquivos já baixados> copia para o perfil.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Apollo, startSite, tempProfile, type TestSite } from './harness';

const real = Boolean(process.env.APOLLO_E2E_REAL_TTS);
let site: TestSite;
let app: Apollo;
let profile: ReturnType<typeof tempProfile>;

beforeAll(async () => {
  if (!real) return;
  site = await startSite();
  profile = tempProfile();
  const from = process.env.APOLLO_E2E_VOICES_DIR;
  if (from) {
    fs.mkdirSync(path.join(profile.dir, 'voices'), { recursive: true });
    for (const f of fs.readdirSync(from)) fs.copyFileSync(path.join(from, f), path.join(profile.dir, 'voices', f));
  }
  app = await Apollo.launch(profile.dir);
});
afterAll(async () => {
  await app?.quit();
  await site?.close();
  profile?.cleanup();
});

describe.skipIf(!real)('leitura em voz alta com a voz de verdade', () => {
  it('baixa a voz (se faltar), sintetiza em português e lê trecho após trecho', { timeout: 300_000 }, async () => {
    await app.send({ type: 'tab:navigate', url: `${site.url}/portugues` });
    await app.until((x) => !app.activeTab(x).loading && app.activeTab(x).live, 'página');
    await app.send({ type: 'speech:start' });
    const s = await app.until((x) => x.speech?.status === 'playing' || x.speech?.status === 'error', 'tocando', 240_000);
    expect(s.speech).toMatchObject({ status: 'playing', voice: 'Faber (português do Brasil)', error: null });
    await app.until((x) => (x.speech?.index ?? 0) >= 1 || x.speech === null, 'segundo trecho', 30_000);
    const after = await app.state();
    expect(after.speech?.status ?? 'fim').not.toBe('error');
    expect(after.settings.speech.voices.find((v) => v.lang === 'pt')!.downloaded).toBe(true);
    expect(after.settings.speech.mb).toBe(81);
  });
});
