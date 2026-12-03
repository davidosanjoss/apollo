import { afterEach, describe, expect, it } from 'vitest';
import { AI_SITES, DEFAULT_ASSISTANTS, isAssistant, pageForSite, parseAssistants, selectionForSite, siteInfo } from '../../src/main/ai/sites';

afterEach(() => { delete process.env.APOLLO_TEST_AI_SITES; });

describe('assistentes do painel de IA', () => {
  it('sites oficiais em https, com seletores do campo de mensagem', () => {
    expect(AI_SITES.map((s) => new URL(s.url).hostname)).toEqual(['claude.ai', 'chatgpt.com', 'gemini.google.com']);
    for (const s of AI_SITES) {
      expect(s.url).toMatch(/^https:/);
      expect(s.newChat).toMatch(/^https:/);
      expect(s.composer.length).toBeGreaterThan(0);
    }
  });

  it('lista guardada: ordem da pessoa, sem repetidos nem desconhecidos; inválida ou vazia = padrão', () => {
    expect(parseAssistants('["gemini","api","gemini","bard"]')).toEqual(['gemini', 'api']);
    expect(parseAssistants('[]')).toEqual(DEFAULT_ASSISTANTS);
    expect(parseAssistants('{"x":1}')).toEqual(DEFAULT_ASSISTANTS);
    expect(parseAssistants('não é json')).toEqual(DEFAULT_ASSISTANTS);
    expect(parseAssistants(null)).toEqual(DEFAULT_ASSISTANTS);
    expect(isAssistant('claude')).toBe(true);
    expect(isAssistant('constructor')).toBe(false);
  });

  it('testes trocam o endereço dos sites (nunca a internet de verdade)', () => {
    process.env.APOLLO_TEST_AI_SITES = JSON.stringify({ claude: 'http://127.0.0.1:1/fake' });
    expect(siteInfo('claude')).toMatchObject({ url: 'http://127.0.0.1:1/fake', newChat: 'http://127.0.0.1:1/fake' });
    expect(siteInfo('gemini').url).toBe('https://gemini.google.com/app');
  });

  it('página e trecho vão marcados (título, endereço e o texto entre aspas triplas)', () => {
    expect(pageForSite('Notícia', 'https://x.com/a', 'Corpo.')).toBe('Sobre esta página: Notícia\nhttps://x.com/a\n\n"""\nCorpo.\n"""\n\n');
    expect(pageForSite('', 'https://x.com/a', 'C')).toMatch(/^Sobre esta página: https:\/\/x\.com\/a\n/);
    expect(selectionForSite('https://x.com/a', 'um trecho')).toBe('Trecho de https://x.com/a:\n\n"""\num trecho\n"""\n\n');
  });
});
