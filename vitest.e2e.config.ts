import os from 'node:os';
import { defineConfig } from 'vitest/config';

// Testes de integração: abrem o Apollo de verdade (build/) e o controlam via CDP.
// Rodar `npm run build` antes. Em Linux sem tela, usar xvfb-run.
//
// Vários arquivos ao mesmo tempo: cada teste abre o próprio Apollo, num perfil temporário e
// em portas escolhidas pelo próprio Electron, então não se atrapalham. Um terço dos núcleos, até 4
// (com 12 núcleos, 4 min viram ~1,5); com mais, testes que dependem de tempo falhavam às vezes. No CI (máquinas de 2 núcleos, já divididas em 3 partes) fica um por vez.
// APOLLO_E2E_WORKERS=1 volta a rodar um por vez (útil para investigar um teste instável).
const workers = Number(process.env.APOLLO_E2E_WORKERS)
  || (process.env.CI ? 1 : Math.max(1, Math.min(4, Math.floor(os.availableParallelism() / 3))));

export default defineConfig({
  test: {
    include: ['tests/e2e/**/*.test.ts'],
    globalSetup: ['tests/e2e/global-setup.ts'],
    environment: 'node',
    testTimeout: 30_000,
    hookTimeout: 60_000,
    fileParallelism: workers > 1,
    maxWorkers: workers,
  },
});
