import { describe, expect, it } from 'vitest';
import { changelogSection, compareVersions, inlineText, parseInline, parseNotes, type NoteBlock } from '../../src/shared/release-notes';

describe('comparar versões', () => {
  it('numérico (0.10 > 0.9), com ou sem "v"', () => {
    expect(compareVersions('v0.10.0', '0.9.9')).toBe(1);
    expect(compareVersions('0.7.0', 'v0.7.0')).toBe(0);
    expect(compareVersions('0.6.1', '0.7')).toBe(-1);
  });
  it('pré-versão é menor que a final', () => {
    expect(compareVersions('0.7.0-beta.1', '0.7.0')).toBe(-1);
    expect(compareVersions('0.7.0', '0.7.0-beta.1')).toBe(1);
    expect(compareVersions('0.7.0-beta.2', '0.7.0-beta.1')).toBe(1);
  });
});

describe('notas de versão (markdown)', () => {
  const t = (s: string) => ({ t: 'text', text: s });
  /** O texto de cada bloco, para conferir a estrutura sem a marcação. */
  const outline = (bs: NoteBlock[]): unknown[] => bs.map((b) => {
    switch (b.type) {
      case 'heading': return `h${b.level} ${inlineText(b.inline)}`;
      case 'paragraph': return inlineText(b.inline);
      case 'list': return { [b.ordered ? `ol${b.start}` : 'ul']: b.items.map(outline) };
      case 'table': return { table: [b.head.map(inlineText), ...b.rows.map((r) => r.map(inlineText))], align: b.align };
      case 'code': return { code: b.text };
      case 'quote': return { quote: outline(b.blocks) };
      case 'rule': return '---';
    }
  });

  it('títulos, itens (com continuação) e parágrafos', () => {
    expect(outline(parseNotes('### Adicionado\n- **Favoritos** com `pastas`\n  e subpastas\n\nVeja [o site](https://x.com).\n'))).toEqual([
      'h3 Adicionado', { ul: [['Favoritos com pastas e subpastas']] }, 'Veja o site.',
    ]);
  });

  it('negrito, itálico, código e link viram marcação (não somem)', () => {
    expect(parseInline('**a** e *b* com `c` em [d](https://x.com/y)')).toEqual([
      { t: 'strong', children: [t('a')] }, t(' e '), { t: 'em', children: [t('b')] }, t(' com '), { t: 'code', text: 'c' }, t(' em '),
      { t: 'link', url: 'https://x.com/y', children: [t('d')] },
    ]);
    expect(parseInline('nome_de_arquivo e 2*3*4')).toEqual([t('nome_de_arquivo e 2'), { t: 'em', children: [t('3')] }, t('4')]);
  });

  // Regressão: a tabela de desempenho do CHANGELOG aparecia como linhas de "|" e "---" na janela de novidades.
  it('tabela, com alinhamento', () => {
    const md = '### Desempenho\n\nComparado com v1.2.0.\n\n| Medida | Resultado | Antes |\n|---|---:|:---:|\n| Abrir o **Apollo** | 388.7 ms | 395 ms |\n| Trocar de aba | 2.7 ms |\n\nNenhuma pior.';
    expect(outline(parseNotes(md))).toEqual([
      'h3 Desempenho', 'Comparado com v1.2.0.',
      { table: [['Medida', 'Resultado', 'Antes'], ['Abrir o Apollo', '388.7 ms', '395 ms'], ['Trocar de aba', '2.7 ms', '']], align: [null, 'right', 'center'] },
      'Nenhuma pior.',
    ]);
  });

  // Regressão: sublistas e listas numeradas viravam uma lista só, sem recuo.
  it('listas dentro de listas, numeradas e com parágrafo', () => {
    const md = '- Abas\n  - congelar\n  - hibernar\n- Menus\n\n1. um\n2. dois\n   mais\n\n3) três';
    expect(outline(parseNotes(md))).toEqual([
      { ul: [['Abas', { ul: [['congelar'], ['hibernar']] }], ['Menus']] },
      { ol1: [['um'], ['dois mais']] },
      { ol3: [['três']] },
    ]);
  });

  it('código, citação, divisória e parágrafo em várias linhas', () => {
    expect(outline(parseNotes('linha um\nlinha dois\n\n```sh\nnpm run check\n  x\n```\n\n> cuidado\n> aqui\n\n---\n\n# Fim'))).toEqual([
      'linha um\nlinha dois', { code: 'npm run check\n  x' }, { quote: ['cuidado aqui'] }, '---', 'h1 Fim',
    ]);
  });

  it('HTML e imagens somem; link só http(s)', () => {
    expect(outline(parseNotes('- <img src=x onerror=alert(1)>Oi ![a](b.png)'))).toEqual([{ ul: [['Oi']] }]);
    expect(outline(parseNotes('- <script>alert(1)</script>Vídeo <style>b{}</style>ok'))).toEqual([{ ul: [['Vídeo ok']] }]);
    expect(parseInline('[clique](javascript:alert(1))')).toEqual([t('clique')]);
    expect(JSON.stringify(parseNotes('[a](data:text/html,x) <a href="javascript:x">b</a>'))).not.toMatch(/javascript|data:/);
  });

  it('markdown enorme ou muito aninhado não trava', () => {
    expect(parseNotes('- a\n'.repeat(5000)).length).toBeLessThanOrEqual(400);
    const deep = Array.from({ length: 50 }, (_, i) => `${'  '.repeat(i)}- n${i}`).join('\n');
    expect(() => parseNotes(deep)).not.toThrow();
    expect(() => parseInline('*'.repeat(5000) + 'x' + '*'.repeat(5000))).not.toThrow();
  });

  it('o CHANGELOG do projeto vira blocos sem "|" nem "**" soltos', async () => {
    const { readFileSync } = await import('node:fs');
    const md = readFileSync('CHANGELOG.md', 'utf8');
    const text = JSON.stringify(parseNotes(md));
    expect(text).not.toMatch(/\|---|\*\*/);
  });
});

describe('seção do CHANGELOG', () => {
  const md = '# Changelog\n\n## [Não lançado]\n\n## [1.2.2] - 2026-12-10\n\n### Corrigido\n- Menu\n\n## [1.2.1] - 2026-12-09\n\n- Antiga\n';
  it('só a versão pedida, sem o título (como o lançamento publica)', () => {
    expect(changelogSection(md, '1.2.2')).toBe('### Corrigido\n- Menu');
    expect(changelogSection(md, '1.2.1')).toBe('- Antiga');
    expect(changelogSection(md, '1.2')).toBe('');
    expect(changelogSection(md, '9.9.9')).toBe('');
  });
  it('a seção do CHANGELOG do projeto bate com o que o workflow publica', async () => {
    const { readFileSync } = await import('node:fs');
    const { execFileSync } = await import('node:child_process');
    const v = JSON.parse(readFileSync('package.json', 'utf8')).version as string;
    const awk = execFileSync('awk', [`/^## \\[${v.replace(/\./g, '\\.')}\\]/{f=1;next} /^## \\[/{f=0} f`, 'CHANGELOG.md'], { encoding: 'utf8' });
    expect(changelogSection(readFileSync('CHANGELOG.md', 'utf8'), v)).toBe(awk.trim());
  });
});
