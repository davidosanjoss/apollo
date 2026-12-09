// Os testes não mexem no computador de quem roda (ver tests/e2e/global-setup.ts).
// Regressão: rodando os testes, apareciam notificações na tela e saía som no fone.
// Regressão: o barramento dos testes ligava sozinho o portal do KDE (o seletor de compartilhar
// a tela abria no monitor) e o ksecretd; cópias ficavam abertas depois dos testes.
import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Apollo, tempProfile } from './harness';

const local = process.platform === 'linux' && !process.env.CI && !process.env.APOLLO_E2E_SHOW;

describe.runIf(local)('testes isolados do computador', () => {
  let app: Apollo;
  let profile: ReturnType<typeof tempProfile>;
  beforeAll(async () => { profile = tempProfile(); app = await Apollo.launch(profile.dir, { APOLLO_TEST_HOOKS: '1' }); });
  afterAll(async () => { await app?.quit(); profile?.cleanup(); });

  it('sem som, num D-Bus só dos testes e sem o chaveiro do sistema', async () => {
    const r = await (await app.main()).eval<{ audio: boolean; bus: string; box: string; display: string }>(`(() => {
      const { app } = process.mainModule.require('electron');
      return { audio: app.commandLine.hasSwitch('disable-audio-output') || process.argv.includes('--disable-audio-output'),
        bus: process.env.DBUS_SESSION_BUS_ADDRESS ?? '', box: process.env.APOLLO_TEST_SECRET_BOX ?? '',
        display: (process.env.WAYLAND_DISPLAY ?? '') + (process.env.DISPLAY ?? '') };
    })()`);
    if (!process.env.APOLLO_E2E_SOUND) expect(r.audio).toBe(true);
    expect(r.bus).toBe(process.env.DBUS_SESSION_BUS_ADDRESS); // o barramento privado do global-setup
    expect(r.bus).not.toMatch(/\/run\/user\//); // não o da sua sessão
    expect(r.box).toBe('1');
    expect(r.display).toBe(''); // nada consegue abrir janela no monitor
    // Nenhum serviço sobe sozinho no barramento dos testes (portal, notificações, chaveiro).
    const names = execFileSync('dbus-send', ['--bus=' + r.bus, '--print-reply', '--dest=org.freedesktop.DBus',
      '/org/freedesktop/DBus', 'org.freedesktop.DBus.ListActivatableNames'], { encoding: 'utf8' });
    expect(names).not.toMatch(/portal|Notifications|secrets|kwalletd/i);
  });
});
