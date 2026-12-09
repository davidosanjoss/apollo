// Congelar abas paradas: quais congelam e quais voltam.
import { describe, expect, it } from 'vitest';
import { canFreeze, FREEZE_AFTER_MIN, pickTabsToFreeze, pickTabsToThaw, type FreezeCandidate } from '../../src/main/freezing';

const MIN = 60_000;
const now = 100 * MIN;
const tab = (p: Partial<FreezeCandidate> = {}): FreezeCandidate => ({
  id: 'a', alive: true, visible: false, keepAwake: false, playingMedia: false, notifies: false, frozen: false,
  lastSeenAt: now - FREEZE_AFTER_MIN * MIN, ...p,
});

describe('congelar abas paradas', () => {
  it('congela a aba fora da tela há o tempo todo', () => {
    expect(pickTabsToFreeze([tab()], now)).toEqual(['a']);
    expect(pickTabsToFreeze([tab({ lastSeenAt: now - FREEZE_AFTER_MIN * MIN + 1 })], now)).toEqual([]);
  });

  it('nunca congela a aba à mostra, sempre ativa, tocando, que notifica, já congelada ou hibernada', () => {
    for (const p of [{ visible: true }, { keepAwake: true }, { playingMedia: true }, { notifies: true }, { frozen: true }, { alive: false }]) {
      expect(canFreeze(tab(p)), JSON.stringify(p)).toBe(false);
    }
  });

  it('descongela a que voltou à tela ou passou a precisar rodar', () => {
    expect(pickTabsToThaw([
      tab({ id: 'parada', frozen: true }),
      tab({ id: 'na-tela', frozen: true, visible: true }),
      tab({ id: 'notifica', frozen: true, notifies: true }),
      tab({ id: 'nao-congelada', visible: true }),
    ])).toEqual(['na-tela', 'notifica']);
  });
});
