// Sites instalados como aplicativo (como no Edge, Chrome e Safari): o site abre numa janela
// própria, sem abas nem barra de endereço, com os logins do workspace, e ganha um atalho no
// menu do sistema (Linux: entrada .desktop; Windows: atalho no menu Iniciar). O atalho chama
// o Apollo com --app=<id>; com o Apollo já aberto, a chamada chega pela segunda instância.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EXEC_ENV } from './default-browser';

export interface WebApp {
  id: string;
  name: string;
  /** Página inicial do aplicativo. */
  url: string;
  workspaceId: string;
  /** Ícone salvo (PNG) em <userData>/web-apps, ou null (ícone do Apollo). */
  icon: string | null;
  /** Atalho criado no sistema (para apagar ao remover). */
  shortcut: string | null;
}

export const APP_ARG = '--app=';
const ID = /^[a-z0-9-]{1,40}$/;

/** Aplicativo pedido na linha de comando (--app=<id>). */
export function appIdFromArgv(argv: string[]): string | null {
  const a = argv.find((x) => x.startsWith(APP_ARG));
  const id = a?.slice(APP_ARG.length) ?? '';
  return ID.test(id) ? id : null;
}

/** Nome do aplicativo a partir do título da página ("Caixa de entrada (3) - Gmail" → "Gmail"). */
export function appName(title: string, url: string): string {
  const parts = title.replace(/\(\d+\)/g, '').split(/\s[-–—|·•]\s/).map((s) => s.trim()).filter(Boolean);
  // O nome do site costuma vir no fim ("Página - Site"); título simples fica como está.
  const name = parts.length > 1 ? parts[parts.length - 1] : parts[0];
  if (name && name.length <= 40) return name;
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return 'Aplicativo'; }
}

export function parseApps(json: string | null): WebApp[] {
  try {
    const list = JSON.parse(json ?? '[]') as WebApp[];
    return Array.isArray(list) ? list.filter((a) => a && ID.test(a.id) && /^https?:/i.test(a.url) && typeof a.name === 'string') : [];
  } catch {
    return [];
  }
}

const desktopName = (id: string) => `apollo-app-${id}.desktop`;
/** Pasta de aplicativos do usuário (XDG_DATA_HOME também vale nos testes). */
export const linuxAppsDir = (home = os.homedir()) => path.join(process.env.XDG_DATA_HOME || path.join(home, '.local/share'), 'applications');

/** Texto da entrada .desktop do aplicativo. Nome sem quebra de linha (não vira outra chave). */
export function appDesktopEntry(a: WebApp, exec: string, icon: string): string {
  const name = a.name.replace(/[\r\n]+/g, ' ').trim() || 'Aplicativo';
  return `[Desktop Entry]
Type=Application
Name=${name}
Comment=${name} (aplicativo do Apollo)
Exec=${EXEC_ENV}${exec} ${APP_ARG}${a.id}
Icon=${icon}
Terminal=false
Categories=Network;
StartupNotify=true
`;
}

/**
 * Cria o atalho no menu do sistema. `exec`: como chamar o Apollo (launchCommand).
 * Devolve onde gravou (para apagar depois), ou null onde não há atalho (Mac).
 */
export function installShortcut(a: WebApp, o: { exec: string; execPath: string; appIcon: string; platform?: NodeJS.Platform;
  writeShortcut?: (file: string, opts: { target: string; args: string; icon: string; iconIndex: number; description: string }) => boolean }): string | null {
  const platform = o.platform ?? process.platform;
  if (platform === 'linux') {
    const dir = linuxAppsDir();
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, desktopName(a.id));
    fs.writeFileSync(file, appDesktopEntry(a, o.exec, a.icon ?? o.appIcon), { mode: 0o644 });
    return file;
  }
  if (platform === 'win32' && o.writeShortcut && process.env.APPDATA) {
    const safe = a.name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '').trim() || 'Aplicativo';
    const file = path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', `${safe}.lnk`);
    return o.writeShortcut(file, { target: o.execPath, args: `${APP_ARG}${a.id}`, icon: o.execPath, iconIndex: 0, description: `${a.name} (Apollo)` }) ? file : null;
  }
  return null;
}

/** Apaga o atalho e o ícone. */
export function removeShortcut(shortcut: string | null, icon: string | null): void {
  for (const f of [shortcut, icon]) if (f) { try { fs.rmSync(f, { force: true }); } catch { /* já não existe */ } }
}
