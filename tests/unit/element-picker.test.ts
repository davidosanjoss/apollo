// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ ipcRenderer: { send: vi.fn(), on: vi.fn() } }));
const { cssEscape, selectorFor } = await import('../../src/preload/element-picker');
const { hideCss, validHideSelector } = await import('../../src/main/customizations');

const html = (s: string) => { document.body.innerHTML = s; };
const pick = (q: string) => selectorFor(document.querySelector(q)!);

beforeEach(() => { document.body.innerHTML = ''; });

describe('seletor do elemento escolhido', () => {
  it('id estável basta', () => {
    html('<div><aside id="comentarios"><p>x</p></aside></div>');
    expect(pick('#comentarios')).toBe('#comentarios');
  });

  it('classes estáveis; ids e classes geradas ficam de fora', () => {
    html('<div class="feed"><div id="ember1234" class="banner css-1x9ab2c">a</div><div class="post">b</div></div>');
    expect(pick('.banner')).toBe('div.banner');
  });

  it('irmãos iguais: usa a posição', () => {
    html('<ul class="menu"><li class="item">a</li><li class="item">b</li><li class="item">c</li></ul>');
    const sel = pick('li:nth-child(2)');
    expect(document.querySelectorAll(sel)).toHaveLength(1);
    expect(document.querySelector(sel)!.textContent).toBe('b');
  });

  it('sempre acha só aquele elemento, mesmo sem id nem classe', () => {
    html('<main><section><div><span>1</span></div><div><span>2</span></div></section><section><div><span>3</span></div></section></main>');
    for (const n of ['1', '2', '3']) {
      const el = [...document.querySelectorAll('span')].find((s) => s.textContent === n)!;
      const sel = selectorFor(el);
      expect(document.querySelectorAll(sel), sel).toHaveLength(1);
      expect(document.querySelector(sel)).toBe(el);
    }
  });

  it('escapa caracteres especiais de classes', () => {
    expect(cssEscape('md:flex')).toBe('md\\:flex');
    expect(cssEscape('1coluna')).toBe('\\31 coluna');
  });
});

describe('regra salva', () => {
  it('aceita seletores comuns e recusa o que poderia fechar a regra', () => {
    expect(validHideSelector('div.banner > a:nth-of-type(2)')).toBe('div.banner > a:nth-of-type(2)');
    // Regressão de segurança: a página manda o seletor; nada de injetar outra regra de CSS.
    for (const bad of ['a { color: red }', 'x; } body { display:none', '@import url(x)', 'a /* x */', '', 42, 'x'.repeat(700)]) {
      expect(validHideSelector(bad), String(bad)).toBeNull();
    }
    expect(hideCss(['#a', '.b'])).toBe('#a { display: none !important; }\n.b { display: none !important; }');
  });
});
