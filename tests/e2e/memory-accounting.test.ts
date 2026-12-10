// Regressão (relatado): o monitor de memória mostrava ~5,5 GB com o sistema em ~2,8 GB
// (somava o RSS de cada processo, contando várias vezes a memória compartilhada). O total
// agora é a soma do PSS, que bate com o uso real.
import fs from 'node:fs';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { Apollo, startSite, tempProfile, waitFor, type Cdp, type TestSite } from './harness';

let site: TestSite;
let app: Apollo;
let profile: ReturnType<typeof tempProfile>;
let main: Cdp;

beforeAll(async () => {
  site = await startSite();
  profile = tempProfile();
  app = await Apollo.launch(profile.dir, { APOLLO_TEST_HOOKS: '1' });
  main = await app.main();
  for (const t of ['Um', 'Dois', 'Tres']) {
    await app.send({ type: 'tab:new', url: `${site.url}/page?title=${t}` });
    await app.until((s) => app.activeTab(s).title === t && !app.activeTab(s).loading, t);
  }
});
afterAll(async () => {
  await app?.quit();
  await site?.close();
  profile?.cleanup();
});

const sumKb = (pids: number[], field: 'Pss' | 'Rss') => pids.reduce((acc, pid) => {
  try {
    const m = new RegExp(`^${field}:\\s+(\\d+) kB`, 'm').exec(fs.readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8'));
    return acc + (m ? Number(m[1]) : 0);
  } catch { return acc; }
}, 0);

describe.skipIf(process.platform !== 'linux')('contabilidade de memória', () => {
  it('total do monitor ≈ soma do PSS dos processos (e bem abaixo da soma do RSS)', async () => {
    await app.send({ type: 'memory:toggle', open: true });
    await app.until((x) => x.memory !== null && x.memory.totalMb > 0, 'monitor');
    const pids = await main.eval<number[]>(`process.mainModule.require('electron').app.getAppMetrics().map((m) => m.pid)`);
    // Regressão (teste instável em paralelo): o monitor é uma leitura de alguns instantes antes;
    // com a máquina ocupada, as páginas ainda crescem no meio e a diferença passava de 15%.
    // Compara de novo até as duas leituras se alinharem (somar o RSS dá mais que o dobro).
    let last = '';
    await waitFor(async () => {
      const s = await app.state();
      const pssMb = sumKb(pids, 'Pss') / 1024;
      const rssMb = sumKb(pids, 'Rss') / 1024;
      const total = s.memory!.totalMb;
      last = `monitor=${total} MB · PSS=${Math.round(pssMb)} MB · RSS somado=${Math.round(rssMb)} MB`;
      return Math.abs(total - pssMb) / pssMb < 0.15 && total < rssMb * 0.9;
    }, 'monitor ≈ PSS', 15_000).catch((e) => { throw new Error(`${(e as Error).message} (${last})`); });
    process.stderr.write(`[memória] ${last}\n`);
    await app.send({ type: 'memory:toggle', open: false });
  });
});
