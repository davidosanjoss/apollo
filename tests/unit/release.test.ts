// npm run release: a seção da versão no CHANGELOG e a trava do benchmark.
import { describe, expect, it } from 'vitest';
import { benchRegressions, releaseChangelog } from '../../scripts/release-changelog.mjs';

const CHANGELOG = `# Changelog

Intro.

## [Não lançado]

### Adicionado
- Coisa nova.

## [1.0.0] - 2026-01-01

### Adicionado
- Antiga.
`;

const BENCH = `## Desempenho — v1.0.0 (abc1234)

2026-02-01 · Electron 45 · mediana de 5+ medidas

| Medida | Resultado | Antes | Diferença |
|---|---:|---:|---:|
| Abrir o Apollo | 400 ms | 410 ms | -10 ms (-2%) |

Nenhuma medida ficou mais de 10% pior.
`;

describe('releaseChangelog', () => {
  it('move "Não lançado" para a versão, deixa um vazio em cima e põe a tabela do benchmark no fim', () => {
    const out = releaseChangelog(CHANGELOG, '1.1.0', '2026-02-01', BENCH);
    expect(out).toContain('## [Não lançado]\n\n## [1.1.0] - 2026-02-01\n\n### Adicionado\n- Coisa nova.\n\n### Desempenho\n\n2026-02-01 · Electron 45');
    expect(out).toContain('Nenhuma medida ficou mais de 10% pior.\n\n## [1.0.0] - 2026-01-01');
    expect(out).not.toContain('## Desempenho —'); // o título do latest.md fica de fora
    expect(out.match(/## \[Não lançado\]/g)).toHaveLength(1);
  });

  it('recusa versão repetida, "Não lançado" vazio ou ausente', () => {
    expect(() => releaseChangelog(CHANGELOG, '1.0.0', 'x', BENCH)).toThrow(/já está/);
    expect(() => releaseChangelog(releaseChangelog(CHANGELOG, '1.1.0', 'x', BENCH), '1.2.0', 'x', BENCH)).toThrow(/nada/);
    expect(() => releaseChangelog('# Changelog\n', '1.1.0', 'x', BENCH)).toThrow(/Não lançado/);
  });
});

describe('benchRegressions', () => {
  it('acha a linha de medida mais lenta do benchmark', () => {
    expect(benchRegressions(BENCH)).toBeNull();
    expect(benchRegressions('**Ficou mais lento (> 10%):** Trocar de aba: 3 → 4 ms.\n')).toBe('Trocar de aba: 3 → 4 ms.');
  });
});
