import { defineConfig } from 'vitest/config';

// Benchmark (bench/): abre o Apollo de verdade e mede o desempenho. `npm run bench`.
export default defineConfig({
  test: {
    include: ['bench/**/*.bench.ts'],
    environment: 'node',
    testTimeout: 15 * 60_000,
    hookTimeout: 120_000,
    fileParallelism: false,
  },
});
