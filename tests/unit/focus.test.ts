// Modo foco: lista de sites, horário (inclusive passando da meia-noite) e ligado na mão.
import { describe, expect, it } from 'vitest';
import { blockedSite, DEFAULT_FOCUS, focusStatus, normalizeSite, parseFocusSettings, scheduleWindow, type FocusSettings } from '../../src/main/focus';

const at = (y: number, mo: number, d: number, h: number, mi = 0) => new Date(y, mo - 1, d, h, mi);
// 2026-12-02 é uma quarta-feira (3).

describe('sites', () => {
  it('normalizeSite aceita endereço colado e tira www, caminho e porta', () => {
    expect(normalizeSite('https://www.YouTube.com/watch?v=1')).toBe('youtube.com');
    expect(normalizeSite('m.facebook.com:443')).toBe('m.facebook.com');
    expect(normalizeSite('reddit')).toBeNull();
    expect(normalizeSite('java script:alert(1)')).toBeNull();
  });

  it('bloqueia o domínio e os subdomínios, não o que só termina parecido', () => {
    const sites = ['youtube.com', 'x.com'];
    expect(blockedSite(sites, 'https://m.youtube.com/feed')).toBe('youtube.com');
    expect(blockedSite(sites, 'https://x.com/home')).toBe('x.com');
    expect(blockedSite(sites, 'https://notyoutube.com/')).toBeNull();
    expect(blockedSite(sites, 'https://dropbox.com/')).toBeNull(); // termina em "x.com" sem o ponto
    expect(blockedSite(sites, 'apollo://home/')).toBeNull();
  });
});

describe('horário', () => {
  const weekdays = { days: [1, 2, 3, 4, 5], start: '08:00', end: '12:00' };

  it('dentro e fora da faixa, e só nos dias escolhidos', () => {
    expect(scheduleWindow(weekdays, at(2026, 12, 2, 9, 30))).toEqual({ active: true, endsAt: at(2026, 12, 2, 12).getTime() });
    expect(scheduleWindow(weekdays, at(2026, 12, 2, 12, 0)).active).toBe(false);
    expect(scheduleWindow(weekdays, at(2026, 12, 6, 9)).active).toBe(false); // domingo
  });

  it('faixa que passa da meia-noite (22h–2h, começando na sexta)', () => {
    const night = { days: [5], start: '22:00', end: '02:00' };
    expect(scheduleWindow(night, at(2026, 12, 4, 23)).endsAt).toBe(at(2026, 12, 5, 2).getTime()); // sexta 23h
    expect(scheduleWindow(night, at(2026, 12, 5, 1)).active).toBe(true); // sábado 1h: ainda é a noite de sexta
    expect(scheduleWindow(night, at(2026, 12, 6, 1)).active).toBe(false); // domingo 1h: sábado não foi escolhido
  });
});

describe('focusStatus', () => {
  const s: FocusSettings = { ...DEFAULT_FOCUS, schedule: { days: [3], start: '08:00', end: '12:00' } };
  const now = at(2026, 12, 2, 9).getTime();

  it('ligado na mão vale até a hora marcada; Infinity = até desligar', () => {
    expect(focusStatus(DEFAULT_FOCUS, now + 60_000, null, now)).toEqual({ active: true, until: now + 60_000, reason: 'manual' });
    expect(focusStatus(DEFAULT_FOCUS, Infinity, null, now)).toEqual({ active: true, until: null, reason: 'manual' });
    expect(focusStatus(DEFAULT_FOCUS, now - 1, null, now).active).toBe(false);
  });

  it('pelo horário, a não ser que tenha sido desligado até o fim da faixa', () => {
    expect(focusStatus(s, null, null, now)).toMatchObject({ active: true, reason: 'schedule' });
    expect(focusStatus(s, null, at(2026, 12, 2, 12).getTime(), now).active).toBe(false);
  });
});

describe('parseFocusSettings', () => {
  it('descarta sites e horários inválidos; JSON quebrado volta ao padrão', () => {
    expect(parseFocusSettings(JSON.stringify({ sites: ['https://www.youtube.com/', 'lixo', 'youtube.com'], schedule: { days: [9], start: '8', end: '9' }, workspaces: ['a', 1] })))
      .toEqual({ sites: ['youtube.com'], schedule: null, workspaces: ['a'] });
    expect(parseFocusSettings('{')).toEqual(DEFAULT_FOCUS);
  });
});
