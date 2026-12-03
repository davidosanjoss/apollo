// @vitest-environment happy-dom
// Markdown das respostas da IA: nada vira HTML ativo.
import { describe, expect, it } from 'vitest';
import { renderMarkdown } from '../../src/aipanel/markdown';

const html = (md: string) => {
  const div = document.createElement('div');
  div.append(renderMarkdown(md));
  return div;
};

describe('renderMarkdown', () => {
  it('HTML no texto aparece como texto', () => {
    const d = html('<script>alert(1)</script> <img src=x onerror=alert(1)>');
    expect(d.querySelector('script, img')).toBeNull();
    expect(d.textContent).toContain('<script>alert(1)</script>');
  });

  it('links só http(s); javascript: fica como texto', () => {
    const d = html('[bom](https://ok.test/a) e [ruim](javascript:alert(1))');
    const links = [...d.querySelectorAll('a')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['https://ok.test/a']);
    expect(d.textContent).toContain('ruim');
  });

  it('blocos de código, listas, títulos e ênfase', () => {
    const d = html('# Título\n\nTexto **forte** e *leve* com `x = 1`.\n\n- um\n- dois\n\n1. a\n2. b\n\n```js\nconst a = "<b>";\n```\n> citação');
    expect(d.querySelector('h2')?.textContent).toBe('Título');
    expect(d.querySelector('strong')?.textContent).toBe('forte');
    expect(d.querySelector('em')?.textContent).toBe('leve');
    expect(d.querySelector('p code')?.textContent).toBe('x = 1');
    expect([...d.querySelectorAll('ul li')].map((l) => l.textContent)).toEqual(['um', 'dois']);
    expect([...d.querySelectorAll('ol li')].map((l) => l.textContent)).toEqual(['a', 'b']);
    expect(d.querySelector('pre code')?.textContent).toBe('const a = "<b>";');
    expect(d.querySelector('pre b')).toBeNull();
    expect(d.querySelector('blockquote')?.textContent).toBe('citação');
  });

  it('bloco de código ainda chegando (sem o fecho) já aparece como código', () => {
    const d = html('Veja:\n```\nlinha 1\nlinha 2');
    expect(d.querySelector('pre code')?.textContent).toBe('linha 1\nlinha 2');
  });

  it('nomes_com_sublinhado não viram itálico', () => {
    expect(html('use minha_variavel_aqui').querySelector('em')).toBeNull();
  });
});
