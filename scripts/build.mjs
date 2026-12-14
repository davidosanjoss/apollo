// Build: TypeScript → build/ com esbuild. Checagem de tipos fica no `npm run typecheck`.
import { build } from 'esbuild';
import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { buildFilters } from './build-filters.mjs';
import { patchTranslatorWorker } from './translate-worker.mjs';

const prod = process.argv.includes('--prod');
rmSync('build', { recursive: true, force: true });

const common = { bundle: true, sourcemap: prod ? false : 'inline', minify: prod, logLevel: 'warning' };

await Promise.all([
  // Processo principal
  build({
    ...common,
    entryPoints: ['src/main/index.ts'],
    outfile: 'build/main.js',
    platform: 'node',
    format: 'cjs',
    target: 'node24',
    external: ['electron', 'electron-updater'],
  }),
  // Preload dos service workers dos sites (clique em notificação → mostrar a aba).
  build({
    ...common,
    entryPoints: ['src/preload/service-worker.ts'],
    outfile: 'build/sw-preload.js',
    platform: 'node',
    format: 'cjs',
    target: 'node24',
    external: ['electron'],
  }),
  // Modo leitura: injetado num mundo isolado da página (texto lido pelo processo principal).
  build({
    ...common,
    entryPoints: ['src/reader/inject.ts'],
    outfile: 'build/reader.js',
    sourcemap: false, // injetado em páginas: pequeno sempre
    minify: true,
    platform: 'browser',
    format: 'iife',
    target: 'chrome140',
  }),
  // Preload das abas (filtros cosméticos e scriptlets). Sandbox: só o módulo electron.
  build({
    ...common,
    entryPoints: ['src/preload/tab.ts'],
    outfile: 'build/tab-preload.js',
    platform: 'node',
    format: 'cjs',
    target: 'node24',
    external: ['electron'],
  }),
  // Atualização das listas de bloqueio (thread separada)
  build({
    ...common,
    entryPoints: ['src/main/privacy/filters-worker.ts'],
    outfile: 'build/filters-worker.js',
    platform: 'node',
    format: 'cjs',
    target: 'node24',
  }),
  // Preload da UI (roda em sandbox: só pode usar o módulo electron)
  build({
    ...common,
    entryPoints: ['src/preload/ui.ts'],
    outfile: 'build/preload.js',
    platform: 'node',
    format: 'cjs',
    target: 'node24',
    external: ['electron'],
  }),
  // Preload da lista de sugestões da barra de endereço
  build({
    ...common,
    entryPoints: ['src/preload/suggest.ts'],
    outfile: 'build/suggest-preload.js',
    platform: 'node',
    format: 'cjs',
    target: 'node24',
    external: ['electron'],
  }),
  // Preload dos menus por cima da página (pastas de favoritos, "⋯")
  build({
    ...common,
    entryPoints: ['src/preload/popover.ts'],
    outfile: 'build/popover-preload.js',
    platform: 'node',
    format: 'cjs',
    target: 'node24',
    external: ['electron'],
  }),
  // Preload das folhas por cima da página (chave do Bitwarden, monitor de memória)
  build({
    ...common,
    entryPoints: ['src/preload/sheet.ts'],
    outfile: 'build/sheet-preload.js',
    platform: 'node',
    format: 'cjs',
    target: 'node24',
    external: ['electron'],
  }),
  // Painel de IA: ponte da página (sandbox) e a página em si.
  build({
    ...common,
    entryPoints: ['src/preload/ai.ts'],
    outfile: 'build/ai-preload.js',
    platform: 'node',
    format: 'cjs',
    target: 'node24',
    external: ['electron'],
  }),
  build({
    ...common,
    entryPoints: ['src/aipanel/app.ts'],
    outfile: 'build/pages/ai/app.js',
    platform: 'browser',
    format: 'iife',
    target: 'chrome140',
  }),
  // Leitura em voz alta (Piper): a thread que fonemiza e sintetiza.
  build({
    ...common,
    entryPoints: ['src/main/tts/worker.ts'],
    outfile: 'build/tts/tts-worker.js',
    platform: 'node',
    format: 'cjs',
    target: 'node24',
    // O onnxruntime-web (ESM) usa import.meta.url; em CJS vira o endereço deste arquivo.
    define: { 'import.meta.url': '__importMetaUrl' },
    banner: { js: "const __importMetaUrl = require('node:url').pathToFileURL(__filename).href;" },
  }),
  // UI
  build({
    ...common,
    entryPoints: ['src/renderer/app.ts'],
    outfile: 'build/pages/ui/app.js',
    platform: 'browser',
    format: 'iife',
    target: 'chrome140',
  }),
]);

// Arquivos estáticos
mkdirSync('build/pages/ui', { recursive: true });
cpSync('src/renderer/index.html', 'build/pages/ui/index.html');
cpSync('src/renderer/styles.css', 'build/pages/ui/styles.css');
cpSync('src/pages', 'build/pages', { recursive: true });

// Tradução local: o motor Bergamot (WASM) roda num worker com os arquivos do pacote; o
// translator-worker.js ganha o caminho do .wasm certo no Windows (ver translate-worker.mjs).
mkdirSync('build/translate', { recursive: true });
for (const f of ['bergamot-translator-worker.js', 'bergamot-translator-worker.wasm']) {
  cpSync(`node_modules/@browsermt/bergamot-translator/worker/${f}`, `build/translate/${f}`);
}
writeFileSync('build/translate/translator-worker.js',
  patchTranslatorWorker(readFileSync('node_modules/@browsermt/bergamot-translator/worker/translator-worker.js', 'utf8')));

// Leitura em voz alta: o fonemizador (espeak-ng) e o motor ONNX em WASM, como vieram dos pacotes.
// Os dados (espeak-ng e as vozes) são baixados na primeira leitura.
for (const f of ['piper_phonemize.js', 'piper_phonemize.wasm']) {
  cpSync(`node_modules/@diffusionstudio/piper-wasm/build/${f}`, `build/tts/${f}`);
}
for (const f of ['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) {
  cpSync(`node_modules/onnxruntime-web/dist/${f}`, `build/tts/${f}`);
}

await buildFilters();

console.log(`build ok${prod ? ' (produção)' : ''}`);
