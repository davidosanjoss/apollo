import { describe, expect, it } from 'vitest';
import { SiteDataCleaner, clearSite } from '../../src/main/privacy/clear-on-close';

/** Sessão falsa: cookies em memória e as chamadas a clearData (recusa origem inválida, como o Electron). */
function fakeSession(domains: string[]) {
  let cookies = domains.map((d) => ({ domain: d, name: 'c', path: '/', secure: true }));
  const cleared: string[][] = [];
  const ses = {
    cookies: {
      get: async () => cookies,
      remove: async (url: string) => { const h = new URL(url).hostname; cookies = cookies.filter((c) => c.domain.replace(/^\./, '') !== h); },
    },
    clearData: async (o: { origins: string[] }) => {
      for (const x of o.origins) if (new URL(x).origin !== x || /^https?:\/\/www\.\d/.test(x)) throw new Error(`Invalid origin: '${x}'`);
      cleared.push(o.origins);
    },
  };
  return { ses: ses as never, cleared, left: () => cookies.map((c) => c.domain) };
}

describe('clearSite', () => {
  it('apaga os cookies do site (subdomínios inclusive) e o armazenamento das origens dele', async () => {
    const f = fakeSession(['.exemplo.com.br', 'conta.exemplo.com.br', 'outro.com']);
    expect(await clearSite(f.ses, 'exemplo.com.br', ['app.exemplo.com.br:8443'])).toBe(2);
    expect(f.left()).toEqual(['outro.com']);
    expect(f.cleared[0]).toEqual(expect.arrayContaining(['https://exemplo.com.br', 'https://www.exemplo.com.br',
      'https://conta.exemplo.com.br', 'https://app.exemplo.com.br:8443']));
  });

  // Regressão: "www." num IP (www.127.0.0.1) é origem inválida e o Electron recusava a chamada
  // inteira: o armazenamento do site ficava para trás.
  it('site que é um IP: nenhuma origem inválida', async () => {
    const f = fakeSession(['127.0.0.1']);
    await clearSite(f.ses, '127.0.0.1', ['127.0.0.1:3000']);
    expect(f.cleared).toHaveLength(1);
    expect(f.cleared[0]).toContain('http://127.0.0.1:3000');
  });
});

describe('SiteDataCleaner', () => {
  const setup = (rule: (site: string) => boolean, open: string[]) => {
    const f = fakeSession(['.marcado.com', '.livre.com']);
    const c = new SiteDataCleaner({ shouldClear: (_w, s) => rule(s), openSites: () => new Set(open), session: () => f.ses }, 0);
    return { f, c };
  };

  it('só apaga o site marcado, e só sem aba aberta', async () => {
    const { f, c } = setup((s) => s === 'marcado.com', ['marcado.com']);
    c.touch('w', 'https://marcado.com/');
    c.touch('w', 'https://livre.com/');
    expect(await c.check('w')).toEqual([]); // ainda aberto
    const closed = setup((s) => s === 'marcado.com', []);
    closed.c.touch('w', 'https://marcado.com/');
    closed.c.touch('w', 'https://livre.com/');
    expect(await closed.c.check('w')).toEqual(['marcado.com']);
    expect(closed.f.left()).toEqual(['.livre.com']);
    expect(f.left()).toHaveLength(2);
  });

  it('varredura ao fechar: todos os sites com cookies, mesmo com aba aberta; com a regra geral, menos as exceções', async () => {
    const { f, c } = setup((s) => s !== 'livre.com', ['marcado.com']);
    expect(await c.sweep('w', false)).toEqual(['marcado.com']);
    expect(f.left()).toEqual(['.livre.com']);
  });
});
