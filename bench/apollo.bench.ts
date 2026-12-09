// Benchmark do Apollo: abre o navegador de verdade (build/, sem janela na tela) e mede o que o
// usuário sente: abrir, memória, carregar página, trocar e abrir abas, abrir janelas e muitas
// abas. Cada medida repete várias vezes e guarda a mediana. O resultado vai para
// benchmarks/results/ e é comparado com a última medição feita NESTA máquina (máquinas diferentes
// não se comparam). Rodar: `npm run bench` (ver benchmarks/README.md).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, it } from 'vitest';
import { Apollo, sleep, startSite, tempProfile, waitFor, type TestSite } from '../tests/e2e/harness';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'benchmarks');
const RUNS = Number(process.env.BENCH_RUNS ?? 5);
/** Piora acima disso (e acima do mínimo absoluto da métrica) é marcada como regressão. */
const REGRESSION = 0.1;

interface Metric { label: string; unit: 'ms' | 'MB'; samples: number[]; median: number; min: number; max: number; better: 'lower'; noise: number }
const metrics: Record<string, Metric> = {};

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const round = (x: number) => Math.round(x * 10) / 10;
/** Guarda uma métrica. `noise`: diferença absoluta abaixo da qual não é regressão (ruído da medida). */
function record(key: string, label: string, unit: Metric['unit'], samples: number[], noise: number): void {
  metrics[key] = { label, unit, samples: samples.map(round), median: round(median(samples)), min: round(Math.min(...samples)), max: round(Math.max(...samples)), better: 'lower', noise };
}

/** Memória de todos os processos do Apollo (conjunto de trabalho), em MB. */
async function memoryMb(app: Apollo): Promise<number> {
  const main = await app.main();
  const kb = await main.eval<number>(`globalThis.__apolloTest.metrics().reduce((t, m) => t + m.memory.workingSetSize, 0)`);
  return kb / 1024;
}

/** Tempo (ms) de um comando até o estado novo chegar à interface com `done(estado)`. */
async function timeCommand(app: Apollo, cmd: object, done: string): Promise<number> {
  return app.ui.eval<number>(`new Promise((resolve) => {
    const t0 = performance.now();
    window.__benchWait = (s) => { if (${done}) { window.__benchWait = null; resolve(performance.now() - t0); } };
    window.apollo.send(${JSON.stringify(cmd)});
  })`);
}

let site: TestSite;
const apps: Apollo[] = [];
const profiles: ReturnType<typeof tempProfile>[] = [];
afterAll(async () => {
  for (const a of apps) await a.quit().catch(() => {});
  for (const p of profiles) p.cleanup();
  await site?.close();
});

async function open(dir?: string): Promise<{ app: Apollo; ms: number }> {
  const p = dir ? null : tempProfile();
  if (p) profiles.push(p);
  const t0 = performance.now();
  const app = await Apollo.launch(dir ?? p!.dir, { APOLLO_TEST_HOOKS: '1' });
  const ms = performance.now() - t0;
  apps.push(app);
  // Um ouvinte só para todas as medidas (timeCommand troca o __benchWait).
  await app.ui.eval(`window.__benchWait = null; window.apollo.onState((s) => window.__benchWait?.(s)); true`);
  return { app, ms };
}
async function close(app: Apollo): Promise<void> {
  await app.quit();
  apps.splice(apps.indexOf(app), 1);
}

it('benchmark', async () => {
  site = await startSite();
  // Outro "site" (localhost × 127.0.0.1): anúncios e rastreadores de terceiros na página pesada.
  const third = site.url.replace('127.0.0.1', 'localhost');
  const heavy = (title: string) => `${site.url}/bench?title=${title}&third=${encodeURIComponent(third)}`;

  // 1. Abrir (perfil novo) e memória parado.
  const starts: number[] = [];
  const idle: number[] = [];
  let reuseDir = '';
  for (let i = 0; i < RUNS; i++) {
    const { app, ms } = await open();
    starts.push(ms);
    await sleep(3000); // termina de abrir (listas de bloqueio, sincronização…)
    idle.push(await memoryMb(app));
    if (i === RUNS - 1) {
      // Prepara um perfil com 5 abas para medir a reabertura.
      for (let t = 0; t < 5; t++) await app.send({ type: 'tab:new', url: heavy(`R${t}`) });
      await sleep(2000);
      reuseDir = app.userData;
    }
    await close(app);
  }
  record('startup', 'Abrir o Apollo (perfil novo)', 'ms', starts, 150);
  record('idle_memory', 'Memória parado, logo depois de abrir', 'MB', idle, 15);

  // 2. Reabrir um perfil com 5 abas (sessão restaurada).
  const reopens: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    const { app, ms } = await open(reuseDir);
    reopens.push(ms);
    await close(app);
  }
  record('reopen', 'Reabrir com 5 abas salvas', 'ms', reopens, 150);

  // 3. Uma sessão para o resto.
  const { app } = await open();
  await sleep(2000);

  // Carregar a página pesada (Navigation Timing da própria página: até o fim do load).
  const loads: number[] = [];
  const dcl: number[] = [];
  for (let i = 0; i < RUNS * 2; i++) {
    const title = `L${i}`;
    await app.send({ type: 'tab:navigate', url: heavy(title) });
    await app.until((s) => app.activeTab(s).title === title && !app.activeTab(s).loading, `carregar ${title}`, 30_000);
    const page = await app.page(`${site.url}/bench?title=${title}`);
    const t = await waitFor(() => page.eval<{ load: number; dcl: number } | null>(`(() => {
      const n = performance.getEntriesByType('navigation')[0]; return n && n.loadEventEnd > 0 ? { load: n.loadEventEnd, dcl: n.domContentLoadedEventEnd } : null; })()`), 'tempos da página');
    page.close();
    loads.push(t.load);
    dcl.push(t.dcl);
  }
  record('page_load', 'Carregar página pesada (até o load)', 'ms', loads, 40);
  record('page_dcl', 'Carregar página pesada (DOM pronto)', 'ms', dcl, 30);

  // Desempenho dentro da página: JavaScript puro e canvas (a proteção contra impressão digital mexe no canvas).
  const page = await app.page(`${site.url}/bench`);
  const js: number[] = [];
  const canvas: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    js.push(await page.eval<number>(`(() => { const t0 = performance.now(); let x = 0; for (let i = 0; i < 3e6; i++) x = (x * 31 + i) % 1000003; window.__x = x; return performance.now() - t0; })()`));
    canvas.push(await page.eval<number>(`(() => { const c = document.createElement('canvas'); c.width = 256; c.height = 256; const g = c.getContext('2d');
      const t0 = performance.now(); for (let i = 0; i < 60; i++) { g.fillStyle = '#' + (i * 4999 % 0xffffff).toString(16).padStart(6, '0'); g.fillRect(0, 0, 256, 256); g.fillText('apollo ' + i, 10, 50); c.toDataURL(); g.getImageData(0, 0, 256, 256); }
      return performance.now() - t0; })()`));
  }
  page.close();
  record('page_js', 'JavaScript na página (laço fixo)', 'ms', js, 5);
  record('page_canvas', 'Canvas na página (desenhar e ler 60×)', 'ms', canvas, 10);

  // Nova aba (página inicial) e trocar de aba.
  const newTabs: number[] = [];
  for (let i = 0; i < RUNS * 2; i++) {
    const before = (await app.state()).activeTabId;
    newTabs.push(await timeCommand(app, { type: 'tab:new' }, `s.activeTabId && s.activeTabId !== ${JSON.stringify(before)}`));
  }
  record('new_tab', 'Abrir nova aba', 'ms', newTabs, 10);

  const tabs = (await app.state()).tabs.map((t) => t.id);
  const a = tabs[0];
  const b = tabs[tabs.length - 1];
  const switches: number[] = [];
  for (let i = 0; i < RUNS * 4; i++) {
    const to = i % 2 ? a : b;
    switches.push(await timeCommand(app, { type: 'tab:activate', tabId: to }, `s.activeTabId === ${JSON.stringify(to)}`));
  }
  record('tab_switch', 'Trocar de aba', 'ms', switches, 10);

  // Abrir uma janela no meio (com a página atrás desfocada): do clique até a foto da página na tela.
  await app.send({ type: 'tab:activate', tabId: a });
  await sleep(800);
  const dialogs: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    dialogs.push(await app.ui.eval<number>(`new Promise((resolve) => {
      const t0 = performance.now();
      const done = () => { if (document.querySelector('#page-shots img')) { obs.disconnect(); resolve(performance.now() - t0); } };
      const obs = new MutationObserver(done); obs.observe(document.getElementById('page-shots'), { childList: true });
      document.getElementById('add-workspace').click();
      setTimeout(() => { obs.disconnect(); resolve(performance.now() - t0); }, 3000);
    })`));
    await app.ui.eval(`document.getElementById('ws-dialog').close(); true`);
    await waitFor(() => app.ui.eval<boolean>(`!document.querySelector('#page-shots img')`), 'janela fechada');
    await sleep(300);
  }
  record('dialog_open', 'Abrir uma janela (workspace) sobre a página', 'ms', dialogs, 25);

  // Muitas abas: 10 páginas pesadas carregadas.
  for (const id of (await app.state()).tabs.map((t) => t.id).slice(1)) await app.send({ type: 'tab:close', tabId: id });
  for (let i = 0; i < 10; i++) {
    await app.send({ type: 'tab:new', url: heavy(`M${i}`) });
    await app.until((s) => app.activeTab(s).title === `M${i}` && !app.activeTab(s).loading, `aba M${i}`, 30_000);
  }
  const many: number[] = [];
  for (let i = 0; i < 3; i++) { await sleep(1500); many.push(await memoryMb(app)); }
  record('memory_10_tabs', 'Memória com 10 abas pesadas abertas', 'MB', many, 40);
  await close(app);

  save();
}, 15 * 60_000);

// ------------------------------------------------------------ resultado

function git(args: string[]): string {
  try { return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim(); } catch { return ''; }
}

/** Identifica a máquina (sem nome nem usuário): só o que muda o desempenho. */
function machine() {
  const cpu = os.cpus()[0]?.model.replace(/\s+/g, ' ').trim() ?? '?';
  const info = { cpu, cores: os.cpus().length, memGb: Math.round(os.totalmem() / 2 ** 30), os: `${os.platform()} ${os.release()}`, arch: os.arch() };
  return { ...info, id: createHash('sha256').update(JSON.stringify([info.cpu, info.cores, info.memGb, info.os.split(' ')[0], info.arch])).digest('hex').slice(0, 12) };
}

function save(): void {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as { version: string };
  const electron = JSON.parse(fs.readFileSync(path.join(ROOT, 'node_modules/electron/package.json'), 'utf8')) as { version: string };
  const dirty = git(['status', '--porcelain', '--untracked-files=no']) !== '';
  const result = {
    // npm run release mede antes de subir a versão: BENCH_VERSION diz qual versão está sendo medida.
    version: process.env.BENCH_VERSION || pkg.version,
    commit: git(['rev-parse', '--short', 'HEAD']) + (dirty ? '-local' : ''),
    date: new Date().toISOString(),
    electron: electron.version,
    runs: RUNS,
    // Mede o build de produção (minificado, sem mapa de código), o que o usuário roda. O de
    // desenvolvimento carrega ~100 MB a mais no processo principal (código aberto e o mapa
    // embutido) e não se compara com ele. Medições antigas, sem o campo, eram de desenvolvimento.
    build: 'prod' as 'prod' | 'dev',
    machine: machine(),
    metrics,
  };
  const dir = path.join(OUT, 'results');
  fs.mkdirSync(dir, { recursive: true });
  const previous = fs.readdirSync(dir).filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as typeof result)
    .filter((r) => r.machine.id === result.machine.id && (r.build ?? 'dev') === result.build)
    .sort((x, y) => x.date.localeCompare(y.date)).at(-1) ?? null;
  const file = `${result.date.slice(0, 10)}-v${result.version}-${result.commit.replace(/[^\w-]/g, '')}.json`;
  fs.writeFileSync(path.join(dir, file), JSON.stringify(result, null, 2) + '\n');

  const lines = [
    `## Desempenho — v${result.version} (${result.commit})`,
    '',
    `${result.date.slice(0, 10)} · Electron ${result.electron} · ${result.machine.cpu}, ${result.machine.cores} núcleos, ${result.machine.memGb} GB · ${result.machine.os} · mediana de ${RUNS}+ medidas`,
    previous ? `Comparado com v${previous.version} (${previous.commit}, ${previous.date.slice(0, 10)}) na mesma máquina.` : 'Primeira medição do build de produção nesta máquina (sem comparação).',
    '',
    '| Medida | Resultado | Antes | Diferença |',
    '|---|---:|---:|---:|',
  ];
  const regressions: string[] = [];
  for (const [key, m] of Object.entries(metrics)) {
    const old = previous?.metrics[key];
    let diff = '—';
    if (old) {
      const d = m.median - old.median;
      const pct = old.median ? d / old.median : 0;
      const worse = d > m.noise && pct > REGRESSION;
      const better = -d > m.noise && -pct > REGRESSION;
      diff = `${d >= 0 ? '+' : ''}${round(d)} ${m.unit} (${pct >= 0 ? '+' : ''}${Math.round(pct * 100)}%)${worse ? ' ⚠️ mais lento' : better ? ' ✅ melhor' : ''}`;
      if (worse) regressions.push(`${m.label}: ${old.median} → ${m.median} ${m.unit}`);
    }
    lines.push(`| ${m.label} | ${m.median} ${m.unit} | ${old ? `${old.median} ${m.unit}` : '—'} | ${diff} |`);
  }
  lines.push('', regressions.length ? `**Ficou mais lento (> ${REGRESSION * 100}%):** ${regressions.join('; ')}.` : 'Nenhuma medida ficou mais de 10% pior.', '');
  const md = lines.join('\n');
  fs.writeFileSync(path.join(OUT, 'latest.md'), md);
  console.log(`\n${md}\nResultado: benchmarks/results/${file}`);
}
