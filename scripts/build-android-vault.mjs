// Gera a extensão embutida do Android (preencher logins): o script de conteúdo é a lógica
// do computador (src/preload) empacotada. Rode depois de mexer em src/android ou src/preload:
//   node scripts/build-android-vault.mjs
// O teste tests/unit/android-vault.test.ts falha se o arquivo gerado estiver desatualizado.
import { build } from 'esbuild';
import { writeFileSync } from 'node:fs';

export const OUT = 'android/app/src/main/assets/vault/content.js';

export async function bundle() {
  const r = await build({
    entryPoints: ['src/android/vault-content.ts'], bundle: true, format: 'iife', target: 'firefox128',
    write: false, legalComments: 'none', charset: 'utf8',
  });
  return '// Gerado por scripts/build-android-vault.mjs — não edite à mão.\n' + r.outputFiles[0].text;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  writeFileSync(OUT, await bundle());
  console.log(`✔ ${OUT}`);
}
