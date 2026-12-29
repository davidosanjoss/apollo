// Gera a extensão embutida do Android (preencher logins): o script de conteúdo é a lógica
// do computador (src/preload) empacotada. Rode depois de mexer em src/android ou src/preload:
//   node scripts/build-android-vault.mjs
// O teste tests/unit/android-vault.test.ts falha se o arquivo gerado estiver desatualizado.
import { build } from 'esbuild';
import { writeFileSync } from 'node:fs';

export const OUT = 'android/app/src/main/assets/vault/content.js';
/** Passkeys: roda no mundo da página (antes dos scripts do site), o mesmo do computador. */
export const OUT_PAGE = 'android/app/src/main/assets/vault/webauthn.js';

export async function bundle() {
  const r = await build({
    entryPoints: ['src/android/vault-content.ts'], bundle: true, format: 'iife', target: 'firefox128',
    write: false, legalComments: 'none', charset: 'utf8',
  });
  return '// Gerado por scripts/build-android-vault.mjs — não edite à mão.\n' + r.outputFiles[0].text;
}

export async function bundlePage() {
  const r = await build({
    stdin: { contents: "import { webauthnShim } from './src/preload/webauthn'; globalThis.__out = webauthnShim();", resolveDir: '.', loader: 'ts' },
    bundle: true, format: 'iife', platform: 'node', write: false, logLevel: 'silent',
  });
  const out = {};
  new Function('globalThis', r.outputFiles[0].text)(out);
  return '// Gerado por scripts/build-android-vault.mjs — não edite à mão.\n' + out.__out + '\n';
}

if (import.meta.url === `file://${process.argv[1]}`) {
  writeFileSync(OUT, await bundle());
  writeFileSync(OUT_PAGE, await bundlePage());
  console.log(`✔ ${OUT}\n✔ ${OUT_PAGE}`);
}
