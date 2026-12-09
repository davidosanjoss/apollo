// Monta a seção da versão no CHANGELOG (usado por scripts/release.mjs; puro, testado em
// tests/unit/release.test.ts).

/**
 * "## [Não lançado]" vira "## [versão] - data", com um "## [Não lançado]" vazio em cima, e a
 * tabela do benchmark (benchmarks/latest.md sem o título) entra no fim da seção, em
 * "### Desempenho".
 */
export function releaseChangelog(text, version, date, benchMd) {
  const head = '## [Não lançado]\n';
  const start = text.indexOf(head);
  if (start < 0) throw new Error('CHANGELOG sem "## [Não lançado]"');
  if (text.includes(`## [${version}]`)) throw new Error(`a versão ${version} já está no CHANGELOG`);
  const bodyStart = start + head.length;
  const next = text.indexOf('\n## [', bodyStart);
  const end = next < 0 ? text.length : next + 1;
  const body = text.slice(bodyStart, end).trim();
  if (!body) throw new Error('nada em "## [Não lançado]" para lançar');
  const table = benchMd.replace(/^## .*\n/, '').trim();
  const section = `## [${version}] - ${date}\n\n${body}\n\n### Desempenho\n\n${table}\n\n`;
  return `${text.slice(0, start)}${head}\n${section}${text.slice(end)}`;
}

/** O benchmark marcou alguma medida como mais lenta? */
export function benchRegressions(benchMd) {
  const m = benchMd.match(/\*\*Ficou mais lento[^*]*\*\*\s*(.+)/);
  return m ? m[1].trim() : null;
}
