import { describe, expect, it } from 'vitest';
import { duplicateTabIds, sameTabKey } from '../../src/shared/duplicates';

const t = (id: string, url: string, pinned = false) => ({ id, url, pinned });

describe('abas duplicadas', () => {
  it('a mesma página com outro #trecho é a mesma', () => {
    expect(sameTabKey('https://a.com/x#y')).toBe('https://a.com/x');
    expect(sameTabKey('https://a.com/x?q=1')).toBe('https://a.com/x?q=1');
  });

  it('fica a primeira de cada página e fecham as outras', () => {
    const tabs = [t('1', 'https://a.com/'), t('2', 'https://b.com/'), t('3', 'https://a.com/#top'), t('4', 'https://a.com/')];
    expect(duplicateTabIds(tabs, null)).toEqual(['3', '4']);
  });

  it('a aba ativa fica, mesmo sendo uma cópia mais à direita', () => {
    const tabs = [t('1', 'https://a.com/'), t('2', 'https://a.com/')];
    expect(duplicateTabIds(tabs, '2')).toEqual(['1']);
  });

  it('fixadas nunca fecham e têm preferência para ficar', () => {
    const tabs = [t('1', 'https://a.com/'), t('2', 'https://a.com/', true), t('3', 'https://a.com/', true)];
    expect(duplicateTabIds(tabs, null)).toEqual(['1']);
  });

  it('páginas iniciais (nova aba) não contam como duplicadas', () => {
    expect(duplicateTabIds([t('1', 'apollo://home'), t('2', 'apollo://home'), t('3', '')], null)).toEqual([]);
  });
});
