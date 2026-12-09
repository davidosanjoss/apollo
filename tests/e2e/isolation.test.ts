// Os testes não mexem no computador de quem roda (ver tests/e2e/global-setup.ts).
// Regressão: rodando os testes, apareciam notificações na tela e saía som no fone.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Apollo, tempProfile } from './harness';

const local = process.platform === 'linux' && !process.env.CI && !process.env.APOLLO_E2E_SHOW;

describe.runIf(local)('testes isolados do computador', () => {
  let app: Apollo;
  let profile: ReturnType<typeof tempProfile>;
  beforeAll(async () => { profile = tempProfile(); app = await Apollo.launch(profile.dir, { APOLLO_TEST_HOOKS: '1' }); });
  afterAll(async () => { await app?.quit(); profile?.cleanup(); });

  it('sem som, num D-Bus só dos testes e sem o chaveiro do sistema', async () => {
    const r = await (await app.main()).eval<{ audio: boolean; bus: string; box: string }>(`(() => {
      const { app } = process.mainModule.require('electron');
      return { audio: app.commandLine.hasSwitch('disable-audio-output') || process.argv.includes('--disable-audio-output'),
        bus: process.env.DBUS_SESSION_BUS_ADDRESS ?? '', box: process.env.APOLLO_TEST_SECRET_BOX ?? '' };
    })()`);
    if (!process.env.APOLLO_E2E_SOUND) expect(r.audio).toBe(true);
    expect(r.bus).toBe(process.env.DBUS_SESSION_BUS_ADDRESS); // o barramento privado do global-setup
    expect(r.bus).not.toMatch(/\/run\/user\//); // não o da sua sessão
    expect(r.box).toBe('1');
  });
});
