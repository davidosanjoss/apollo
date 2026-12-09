import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { appDesktopEntry, appIdFromArgv, appName, installShortcut, parseApps, removeShortcut, type WebApp } from '../../src/main/web-apps';

const app = (over: Partial<WebApp> = {}): WebApp => ({ id: 'abc-1', name: 'Gmail', url: 'https://mail.google.com/', workspaceId: 'w', icon: null, shortcut: null, ...over });

describe('sites como aplicativo', () => {
  it('--app=<id> na linha de comando (só ids válidos)', () => {
    expect(appIdFromArgv(['apollo', '--app=abc-1'])).toBe('abc-1');
    expect(appIdFromArgv(['apollo', 'https://a.com'])).toBeNull();
    expect(appIdFromArgv(['apollo', '--app=../../x'])).toBeNull();
  });

  it('nome pelo título da página', () => {
    expect(appName('Caixa de entrada (3) - Gmail', 'https://mail.google.com/')).toBe('Gmail');
    expect(appName('WhatsApp', 'https://web.whatsapp.com/')).toBe('WhatsApp');
    expect(appName('Notion – O espaço de trabalho', 'https://www.notion.so/')).toBe('O espaço de trabalho');
    expect(appName('', 'https://www.notion.so/x')).toBe('notion.so');
  });

  it('entrada .desktop chama o Apollo com --app; nome não injeta outra chave', () => {
    const text = appDesktopEntry(app({ name: 'Mal\nExec=rm -rf ~' }), '"/opt/Apollo.AppImage"', '/i.png');
    expect(text).toContain('Exec=env -u CHROME_DESKTOP "/opt/Apollo.AppImage" --app=abc-1\n');
    expect(text).toContain('Name=Mal Exec=rm -rf ~\n');
    expect(text.match(/^Exec=/gm)).toHaveLength(1);
  });

  it('lista salva: ignora itens estragados', () => {
    expect(parseApps(JSON.stringify([app(), { id: 'X Y', url: 'https://a', name: 'a' }, { id: 'ok', url: 'javascript:1', name: 'b' }]))).toHaveLength(1);
    expect(parseApps('lixo')).toEqual([]);
  });

  describe('atalho', () => {
    const old = process.env.XDG_DATA_HOME;
    afterEach(() => { process.env.XDG_DATA_HOME = old; });

    it('Linux: grava e apaga a entrada no menu', () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apollo-apps-'));
      process.env.XDG_DATA_HOME = dir;
      const file = installShortcut(app(), { exec: '"/x/apollo"', execPath: '/x/apollo', appIcon: '/x/icon.png', platform: 'linux' })!;
      expect(file).toBe(path.join(dir, 'applications', 'apollo-app-abc-1.desktop'));
      expect(fs.readFileSync(file, 'utf8')).toContain('Icon=/x/icon.png');
      removeShortcut(file, null);
      expect(fs.existsSync(file)).toBe(false);
      fs.rmSync(dir, { recursive: true, force: true });
    });

    it('Windows: atalho no menu Iniciar com --app; Mac: nenhum', () => {
      const oldAppData = process.env.APPDATA;
      process.env.APPDATA = 'C:\\Users\\x\\AppData\\Roaming';
      const calls: unknown[] = [];
      const file = installShortcut(app({ name: 'Meu: App?' }), { exec: '', execPath: 'C:\\Apollo\\Apollo.exe', appIcon: '', platform: 'win32',
        writeShortcut: (f, o) => { calls.push([f, o.args]); return true; } });
      expect(file).toMatch(/Programs.Meu App\.lnk$/);
      expect(calls[0]).toEqual([file, '--app=abc-1']);
      expect(installShortcut(app(), { exec: '', execPath: '', appIcon: '', platform: 'darwin' })).toBeNull();
      process.env.APPDATA = oldAppData;
    });
  });
});
