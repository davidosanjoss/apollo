#!/usr/bin/env node
// Prepara uma versão na dev (passos 1 e 2 de docs/RELEASING.md), sem enviar nada:
//   npm run release -- 1.3.0            (--force lança mesmo com medida mais lenta)
// 1. Confere a branch (dev) e que não há mudanças pendentes.
// 2. Mede o desempenho (npm run bench, build de produção) e para se algo ficou >10% mais lento.
// 3. Move "Não lançado" para a versão no CHANGELOG, com a tabela do benchmark.
// 4. Sobe a versão (package.json e package-lock.json) e roda o npm run check.
// 5. Commita só esses arquivos e o resultado do benchmark. PR, tag e push ficam com você.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { benchRegressions, releaseChangelog } from './release-changelog.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const version = args.find((a) => !a.startsWith('-'));
const force = args.includes('--force');

const run = (cmd, a, opts = {}) => execFileSync(cmd, a, { cwd: ROOT, stdio: 'inherit', ...opts });
const out = (cmd, a) => execFileSync(cmd, a, { cwd: ROOT, encoding: 'utf8' }).trim();
const fail = (msg) => { console.error(`\n✘ ${msg}`); process.exit(1); };

if (!version || !/^\d+\.\d+\.\d+$/.test(version)) fail('uso: npm run release -- X.Y.Z [--force]');
if (out('git', ['branch', '--show-current']) !== 'dev') fail('lance a partir da branch dev');
if (out('git', ['status', '--porcelain', '--untracked-files=no'])) fail('há mudanças não commitadas');
const current = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
if (current === version) fail(`o package.json já está em ${version}`);

console.log(`\n▶ Benchmark (build de produção)…`);
const before = new Set(fs.readdirSync(path.join(ROOT, 'benchmarks/results')));
run('npm', ['run', 'bench'], { env: { ...process.env, BENCH_VERSION: version } });
const bench = fs.readFileSync(path.join(ROOT, 'benchmarks/latest.md'), 'utf8');
const slower = benchRegressions(bench);
if (slower && !force) fail(`ficou mais lento: ${slower}\nInvestigue antes de lançar (ou rode de novo com --force e explique no CHANGELOG).`);
const results = fs.readdirSync(path.join(ROOT, 'benchmarks/results')).filter((f) => !before.has(f));

console.log(`\n▶ CHANGELOG e versão ${current} → ${version}…`);
const changelog = path.join(ROOT, 'CHANGELOG.md');
const date = new Date().toISOString().slice(0, 10);
try {
  fs.writeFileSync(changelog, releaseChangelog(fs.readFileSync(changelog, 'utf8'), version, date, bench));
} catch (err) {
  fail(err.message);
}
run('npm', ['version', version, '--no-git-tag-version'], { stdio: 'ignore' });

console.log('\n▶ npm run check…');
try {
  run('npm', ['run', 'check']);
} catch {
  fail('o check falhou: nada foi commitado (CHANGELOG e versão ficaram alterados para você ver)');
}

run('git', ['add', 'CHANGELOG.md', 'package.json', 'package-lock.json', 'benchmarks/latest.md',
  ...results.map((f) => `benchmarks/results/${f}`)]);
run('git', ['commit', '-q', '-m', `chore: release v${version}`]);
console.log(`\n✔ v${version} pronta na dev (commit ${out('git', ['rev-parse', '--short', 'HEAD'])}).`);
console.log('Próximos passos (docs/RELEASING.md): push da dev, PR dev → main, merge com o CI verde, tag na main.');
