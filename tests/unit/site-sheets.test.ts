// Proteção (escudo) e permissões (engrenagem) do site: folhas no formato da janela da chave.
import { describe, expect, it } from 'vitest';
import type { SitePermissions, SitePrivacy } from '../../src/shared/types';
import { permissionsSheet, privacySheet } from '../../src/main/site-sheets';
import { hasCustomPermissions, shieldState } from '../../src/shared/shield';

const site = (over: Partial<SitePrivacy> = {}): SitePrivacy => ({
  site: 'office.com',
  toggles: { ads: true, trackers: true, thirdPartyCookies: true, urlCleaning: true, httpsOnly: true, fingerprinting: true, clearOnClose: false },
  source: { ads: 'default', trackers: 'default', thirdPartyCookies: 'default', urlCleaning: 'default', httpsOnly: 'default',
    fingerprinting: 'default', clearOnClose: 'default' },
  siteRules: { ads: null, trackers: null, thirdPartyCookies: null, urlCleaning: null, httpsOnly: null, fingerprinting: null, clearOnClose: null },
  tabPaused: false,
  blocked: { ads: 3, trackers: 1 },
  ...over,
});
const rows = (p: SitePrivacy) => privacySheet(p).model.sections.flatMap((s) => s.rows);
const row = (p: SitePrivacy, key: string) => rows(p).find((r) => r.key === key)!;

describe('privacySheet (escudo)', () => {
  it('cabeçalho com o domínio e o que foi bloqueado; "Pausar" no canto', () => {
    const { model, commands } = privacySheet(site());
    expect(model).toMatchObject({ title: 'Proteção', sub: 'office.com · 4 bloqueios nesta página', badge: 'shield',
      head: { label: 'Pausar' } });
    expect(commands.get(model.head!.key)).toEqual({ type: 'privacy:pause-tab', paused: true });
    expect(model.sections.map((s) => s.title)).toEqual(['Neste site', 'Mais proteções', 'Dados do site']);
    expect(model.sections[0].rows.map((r) => r.tag)).toEqual(['3', '1']); // quanto cada um bloqueou nesta página
  });

  it('cada proteção é um interruptor; virar grava a regra do site com o valor oposto', () => {
    const p = site();
    const { commands } = privacySheet(p);
    const ads = row(p, 'ads');
    expect(ads).toMatchObject({ name: 'Bloquear anúncios', toggle: { on: true, enabled: true } });
    expect(commands.get(ads.toggle!.key)).toEqual({ type: 'privacy:set', scope: 'site', feature: 'ads', enabled: false });
    expect(rows(p).filter((r) => r.toggle).map((r) => r.key)).toEqual(
      ['ads', 'trackers', 'thirdPartyCookies', 'urlCleaning', 'httpsOnly', 'fingerprinting', 'clearOnClose']);
  });

  it('com regra do site: "Só neste site" e a linha para voltar ao padrão', () => {
    const p = site({ toggles: { ...site().toggles, thirdPartyCookies: false }, siteRules: { ...site().siteRules, thirdPartyCookies: false } });
    const { model, commands } = privacySheet(p);
    const tpc = row(p, 'thirdPartyCookies');
    expect(tpc).toMatchObject({ sub: 'Só neste site', toggle: { on: false } });
    expect(commands.get(tpc.toggle!.key)).toMatchObject({ feature: 'thirdPartyCookies', enabled: true });
    const reset = model.sections.at(-1)!.rows[0];
    expect(reset.name).toBe('Usar o padrão neste site');
    expect(commands.get(reset.open!)).toEqual({ type: 'privacy:reset-site' });
    expect(rows(site()).some((r) => r.key === 'reset')).toBe(false);
  });

  it('pausada na aba: interruptores da página desligados; apagar ao fechar continua (é do site); "Retomar"', () => {
    const p = site({ tabPaused: true });
    const { model, commands } = privacySheet(p);
    expect(row(p, 'ads').toggle!.enabled).toBe(false);
    expect(row(p, 'fingerprinting').toggle!.enabled).toBe(false);
    expect(row(p, 'clearOnClose').toggle).toMatchObject({ enabled: true, on: false });
    expect(model.sub).toBe('office.com · pausada nesta aba');
    expect(model.head).toMatchObject({ label: 'Retomar', primary: true });
    expect(commands.get(model.head!.key)).toEqual({ type: 'privacy:pause-tab', paused: false });
  });
});

describe('shieldState', () => {
  it('on / partial / off', () => {
    expect(shieldState(site())).toBe('on');
    expect(shieldState(site({ toggles: { ...site().toggles, ads: false } }))).toBe('partial');
    expect(shieldState(site({ toggles: { ...site().toggles, ads: false, trackers: false } }))).toBe('off');
    expect(shieldState(site({ tabPaused: true }))).toBe('off');
  });
});

const info = (decisions: Partial<Record<string, 'allow' | 'deny'>> = {}): SitePermissions => ({
  origin: 'https://teams.microsoft.com',
  entries: (['notifications', 'media-video', 'media-audio', 'geolocation'] as const).map((kind) => ({ kind, decision: decisions[kind] ?? null })),
});

describe('permissionsSheet (engrenagem)', () => {
  it('domínio no cabeçalho; uma linha por permissão com o padrão de cada uma', () => {
    const { model } = permissionsSheet(info());
    expect(model).toMatchObject({ title: 'Permissões do site', sub: 'teams.microsoft.com', badge: 'sliders' });
    expect(model.sections[0].rows.map((r) => [r.name, r.sub])).toEqual([
      ['Notificações', 'Padrão: bloqueado'], ['Câmera', 'Padrão: perguntar'], ['Microfone', 'Padrão: perguntar'], ['Localização', 'Padrão: perguntar'],
    ]);
    expect(model.footer![0]).toBe('Tudo no padrão');
  });

  it('padrão / permitir / bloquear lado a lado, o atual marcado; cada um grava a decisão (null = padrão)', () => {
    const { model, commands } = permissionsSheet(info({ 'media-video': 'allow' }));
    const cam = model.sections[0].rows.find((r) => r.key === 'media-video')!;
    expect(cam.sub).toBe('Permitido neste site');
    expect(cam.choice!.map((c) => [c.label, c.on])).toEqual([['Padrão', false], ['Permitir', true], ['Bloquear', false]]);
    expect(cam.choice!.map((c) => commands.get(c.key))).toEqual([
      { type: 'permission:set', origin: 'https://teams.microsoft.com', kind: 'media-video', decision: null },
      { type: 'permission:set', origin: 'https://teams.microsoft.com', kind: 'media-video', decision: 'allow' },
      { type: 'permission:set', origin: 'https://teams.microsoft.com', kind: 'media-video', decision: 'deny' },
    ]);
    expect(model.footer![0]).toBe('1 ajuste neste site');
  });

  it('destaque da engrenagem quando há permissão definida', () => {
    expect(hasCustomPermissions(info())).toBe(false);
    expect(hasCustomPermissions(info({ geolocation: 'deny' }))).toBe(true);
  });
});
