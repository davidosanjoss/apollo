// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PageTranslator as Base, sampleText } from '../../src/preload/translate';

/** Todo tradutor criado no teste é encerrado no fim (senão o observador dele segue traduzindo). */
const live: Base[] = [];
class PageTranslator extends Base {
  constructor(...a: ConstructorParameters<typeof Base>) { super(...a); live.push(this); }
}
afterEach(() => { for (const t of live.splice(0)) t.restore(); });

const html = (s: string) => { document.body.innerHTML = s; };
/** "Tradutor" de teste: põe [pt] na frente; guarda o que recebeu. */
function fake() {
  const seen: string[][] = [];
  return { seen, fn: async (texts: string[]) => { seen.push(texts); return texts.map((t) => `[pt] ${t}`); } };
}
const tick = (ms = 600) => new Promise((r) => setTimeout(r, ms));

beforeEach(() => html(''));

describe('PageTranslator', () => {
  it('troca o texto no lugar (elementos e eventos continuam), mantendo os espaços', async () => {
    html('<p id="p">Hello <a id="a" href="#">world</a> again </p>');
    const a = document.getElementById('a')!;
    let clicked = 0;
    a.addEventListener('click', () => clicked++);
    const f = fake();
    await new PageTranslator(document, f.fn).start();
    expect(document.getElementById('p')!.innerHTML).toBe('[pt] Hello <a id="a" href="#">[pt] world</a> [pt] again ');
    expect(document.getElementById('a')).toBe(a);
    a.click();
    expect(clicked).toBe(1);
  });

  it('não traduz código, campos, scripts nem o que o site marcou como não traduzível', async () => {
    html(`<p>Texto normal</p><code>const x = 1</code><pre>ls -la</pre><textarea>rascunho meu</textarea>
      <script>var a = "texto";</script><p translate="no">Marca Registrada</p><span class="notranslate">Nome Próprio</span>`);
    const f = fake();
    await new PageTranslator(document, f.fn).start();
    expect(f.seen.flat()).toEqual(['Texto normal']);
  });

  it('atributos visíveis (placeholder, title, alt) também; "mostrar original" desfaz tudo', async () => {
    html('<input id="i" placeholder="Search here"><img id="g" alt="A cat"><p id="p">Hi there</p>');
    const t = new PageTranslator(document, fake().fn);
    await t.start();
    expect(document.getElementById('i')!.getAttribute('placeholder')).toBe('[pt] Search here');
    expect(document.getElementById('g')!.getAttribute('alt')).toBe('[pt] A cat');
    t.restore();
    expect(document.getElementById('i')!.getAttribute('placeholder')).toBe('Search here');
    expect(document.getElementById('p')!.textContent).toBe('Hi there');
  });

  it('conteúdo que aparece depois é traduzido; depois de "mostrar original", não', async () => {
    const t = new PageTranslator(document, fake().fn);
    await t.start();
    const p = document.createElement('p');
    p.textContent = 'Loaded later';
    document.body.append(p);
    await tick();
    expect(p.textContent).toBe('[pt] Loaded later');
    t.restore();
    const q = document.createElement('p');
    q.textContent = 'After restore';
    document.body.append(q);
    await tick();
    expect(q.textContent).toBe('After restore');
  });

  it('a página troca o texto enquanto traduz: o texto novo não é sobrescrito', async () => {
    html('<p id="p">Old text</p>');
    const node = document.getElementById('p')!.firstChild as Text;
    const t = new PageTranslator(document, async (texts) => { node.nodeValue = 'Page changed it'; return texts.map((x) => `[pt] ${x}`); });
    await t.start();
    expect(node.nodeValue).toBe('Page changed it');
    t.restore();
  });
});

describe('sampleText', () => {
  it('só texto de verdade, sem scripts nem código', () => {
    html('<p>Primeira frase.</p><script>var lixo = 1;</script><p>Segunda frase.</p><code>x()</code>');
    expect(sampleText(document)).toBe('Primeira frase. Segunda frase.');
  });
});
