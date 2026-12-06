// Proteção (escudo) e permissões (engrenagem) do site, no mesmo formato da janela da chave:
// folhas por cima da página (src/main/sheet.ts) em vez de menus nativos. Puro (testável).
import { PERMISSION_LABELS, type PermissionKind, type PrivacyFeature, type SheetModel, type SheetRow, type SitePermissions,
  type SitePrivacy, type UiCommand } from '../shared/types';

type Built = { model: SheetModel; commands: Map<string, UiCommand> };

function keys(): { commands: Map<string, UiCommand>; key: (cmd: UiCommand) => string } {
  const commands = new Map<string, UiCommand>();
  let n = 0;
  return { commands, key: (cmd) => { const k = `k${n++}`; commands.set(k, cmd); return k; } };
}

const QUICK: [PrivacyFeature, string][] = [
  ['ads', 'Bloquear anúncios'],
  ['trackers', 'Bloquear rastreadores'],
];
const MORE: [PrivacyFeature, string][] = [
  ['thirdPartyCookies', 'Bloquear cookies de terceiros'],
  ['urlCleaning', 'Limpar rastreio dos links'],
  ['httpsOnly', 'Só conexões seguras (HTTPS)'],
  ['fingerprinting', 'Proteção contra impressão digital'],
];
const CLEAR: [PrivacyFeature, string] = ['clearOnClose', 'Apagar dados deste site ao fechar'];

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function privacySheet(p: SitePrivacy): Built {
  const { commands, key } = keys();
  const hasOverride = [...QUICK, ...MORE, CLEAR].some(([f]) => p.siteRules[f] !== null);
  // Virar o interruptor grava uma regra do domínio (neste workspace) com o valor oposto ao atual.
  const blocked: Partial<Record<PrivacyFeature, number>> = p.tabPaused ? {} : { ads: p.blocked.ads, trackers: p.blocked.trackers };
  const row = ([feature, label]: [PrivacyFeature, string], enabled = !p.tabPaused): SheetRow => ({
    key: feature,
    name: label,
    tag: blocked[feature] ? String(blocked[feature]) : undefined,
    sub: p.siteRules[feature] === null ? undefined : 'Só neste site',
    dim: !enabled,
    toggle: { key: key({ type: 'privacy:set', scope: 'site', feature, enabled: !p.toggles[feature] }), on: p.toggles[feature], enabled },
  });
  const { ads, trackers } = p.blocked;
  const model: SheetModel = {
    title: 'Proteção',
    sub: p.tabPaused ? `${p.site} · pausada nesta aba` : `${p.site} · ${count(ads + trackers, 'bloqueio', 'bloqueios')} nesta página`,
    badge: 'shield',
    head: { key: key({ type: 'privacy:pause-tab', paused: !p.tabPaused }), label: p.tabPaused ? 'Retomar' : 'Pausar',
      primary: p.tabPaused },
    sections: [
      { title: 'Neste site', rows: QUICK.map((f) => row(f)) },
      { title: 'Mais proteções', rows: MORE.map((f) => row(f)) },
      // Do site no workspace, não da página: vale mesmo com a proteção pausada nesta aba.
      { title: 'Dados do site', rows: [row(CLEAR, true)] },
    ],
    footer: [hasOverride ? 'Este site tem ajustes próprios' : 'Usando o padrão do workspace', ''],
  };
  if (hasOverride) {
    model.sections.push({ rows: [{ key: 'reset', name: 'Usar o padrão neste site', open: key({ type: 'privacy:reset-site' }) }] });
  }
  return { model, commands };
}

/** O que vale sem regra: notificações não têm "perguntar" (ver ARCHITECTURE D10). */
const defaultLabel = (kind: PermissionKind) => (kind === 'notifications' ? 'bloqueado' : 'perguntar');

export function permissionsSheet(info: SitePermissions): Built {
  const { commands, key } = keys();
  const host = new URL(info.origin).host;
  const rows = info.entries.map(({ kind, decision }): SheetRow => ({
    key: kind,
    name: PERMISSION_LABELS[kind],
    sub: decision === 'allow' ? 'Permitido neste site' : decision === 'deny' ? 'Bloqueado neste site' : `Padrão: ${defaultLabel(kind)}`,
    choice: ([[null, 'Padrão', undefined], ['allow', 'Permitir', 'ok'], ['deny', 'Bloquear', 'no']] as const).map(([d, label, tone]) => ({
      key: key({ type: 'permission:set', origin: info.origin, kind, decision: d }),
      label,
      on: decision === d,
      tone,
    })),
  }));
  const custom = info.entries.filter((e) => e.decision !== null).length;
  return {
    model: {
      title: 'Permissões do site',
      sub: host,
      badge: 'sliders',
      sections: [{ rows }],
      empty: 'Nenhuma permissão para este site.',
      footer: [custom ? `${count(custom, 'ajuste', 'ajustes')} neste site` : 'Tudo no padrão', ''],
    },
    commands,
  };
}
