// Isola os testes de integração do seu computador (Linux, fora do CI): um barramento D-Bus só
// deles. Assim as notificações dos testes não aparecem na tela, os testes da mini janela e do
// vídeo flutuante não carregam scripts no seu KWin e nada é gravado no seu chaveiro (KWallet):
// os segredos ficam numa caixa de teste (APOLLO_TEST_SECRET_BOX). O som sai mudo (ver harness).
// APOLLO_E2E_SHOW=1 (janelas na tela) usa a sessão de verdade. O CI já roda num D-Bus próprio,
// com um chaveiro de verdade.
import { execFileSync } from 'node:child_process';

export default function setup(): (() => void) | void {
  if (process.platform !== 'linux' || process.env.CI || process.env.APOLLO_E2E_SHOW) return;
  let out: string;
  try {
    out = execFileSync('dbus-daemon', ['--session', '--fork', '--print-address=1', '--print-pid=1'], { encoding: 'utf8' });
  } catch {
    console.warn('[e2e] dbus-daemon indisponível: os testes usam a sessão do sistema (notificações podem aparecer)');
    return;
  }
  const [address, pid] = out.trim().split('\n');
  process.env.DBUS_SESSION_BUS_ADDRESS = address;
  process.env.APOLLO_TEST_SECRET_BOX = '1';
  return () => { try { process.kill(Number(pid)); } catch { /* já saiu */ } };
}
