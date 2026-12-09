// Isola os testes de integração do seu computador (Linux, fora do CI): um barramento D-Bus só
// deles. Assim as notificações dos testes não aparecem na tela, os testes da mini janela e do
// vídeo flutuante não carregam scripts no seu KWin e nada é gravado no seu chaveiro (KWallet):
// os segredos ficam numa caixa de teste (APOLLO_TEST_SECRET_BOX). O som sai mudo (ver harness).
// APOLLO_E2E_SHOW=1 (janelas na tela) usa a sessão de verdade. O CI já roda num D-Bus próprio,
// com um chaveiro de verdade.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Barramento sem serviços que sobem sozinhos. Regressão: com a configuração padrão de sessão,
// pedir para compartilhar a tela fazia o barramento dos testes ligar o portal do KDE
// (xdg-desktop-portal), que abria o seletor de tela no monitor de verdade; o mesmo valeria
// para o serviço de notificações do Plasma.
const BUS_CONFIG = `<!DOCTYPE busconfig PUBLIC "-//freedesktop//DTD D-Bus Bus Configuration 1.0//EN"
 "http://www.freedesktop.org/standards/dbus/1.0/busconfig.dtd">
<busconfig>
  <type>session</type>
  <listen>unix:tmpdir=${os.tmpdir()}</listen>
  <policy context="default">
    <allow send_destination="*" eavesdrop="true"/>
    <allow eavesdrop="true"/>
    <allow own="*"/>
  </policy>
</busconfig>
`;

export default function setup(): (() => void) | void {
  if (process.platform !== 'linux' || process.env.CI || process.env.APOLLO_E2E_SHOW) return;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apollo-e2e-bus-'));
  const config = path.join(dir, 'bus.conf');
  fs.writeFileSync(config, BUS_CONFIG);
  let out: string;
  try {
    out = execFileSync('dbus-daemon', [`--config-file=${config}`, '--fork', '--print-address=1', '--print-pid=1'], { encoding: 'utf8' });
  } catch {
    console.warn('[e2e] dbus-daemon indisponível: os testes usam a sessão do sistema (notificações podem aparecer)');
    return;
  }
  const [address, pid] = out.trim().split('\n');
  process.env.DBUS_SESSION_BUS_ADDRESS = address;
  process.env.APOLLO_TEST_SECRET_BOX = '1';
  // Sem acesso à tela de verdade: o Apollo dos testes desenha em memória (headless) e nenhum
  // programa que ele chame consegue abrir janela no seu monitor.
  delete process.env.WAYLAND_DISPLAY;
  delete process.env.DISPLAY;
  return () => {
    try { process.kill(Number(pid)); } catch { /* já saiu */ }
    fs.rmSync(dir, { recursive: true, force: true });
  };
}
