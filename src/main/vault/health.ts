// Saúde das senhas do cofre (como a verificação de senhas do Chrome e o monitor do Edge):
// fracas, repetidas e vazadas. As senhas nunca saem do processo principal: a interface só
// recebe nome, usuário e site de cada login.
//
// Vazadas: Have I Been Pwned por k-anonimato. Só os 5 primeiros caracteres do SHA-1 da senha
// vão ao serviço, que devolve centenas de finais parecidos (com enchimento, para nem o tamanho
// da resposta dizer algo); a comparação é feita aqui.
import crypto from 'node:crypto';
import type { PasswordHealthItem, PasswordHealthReport } from '../../shared/types';

/** APOLLO_PWNED_API: serviço falso nos testes de integração (nunca o de verdade). */
export const PWNED_RANGE_URL = process.env.APOLLO_PWNED_API ?? 'https://api.pwnedpasswords.com/range/';

/** Senhas comuns demais (as primeiras de qualquer lista de vazamento, também em português). */
const COMMON = new Set(['password', 'senha', 'senha123', '123456', '12345678', '123456789', '1234567890', 'qwerty', 'qwerty123', 'abc123',
  'password1', 'iloveyou', 'admin', 'admin123', 'welcome', 'letmein', 'monkey', 'dragon', 'football', 'futebol', 'brasil', 'flamengo',
  'corinthians', 'palmeiras', 'mudar123', 'trocar123', 'teste123', 'gabriel', 'amor', 'deus']);
const SEQUENCES = ['0123456789', '9876543210', 'abcdefghijklmnopqrstuvwxyz', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm'];

/** Fraca: curta, comum, repetitiva ou com poucos tipos de caractere para o tamanho. */
export function isWeak(pw: string): boolean {
  if (pw.length < 8) return true;
  const lower = pw.toLowerCase();
  if (COMMON.has(lower) || COMMON.has(lower.replace(/[\d!@#$%.]+$/, ''))) return true;
  if (/^(.)\1+$/.test(pw) || /^(.{1,3})\1+$/.test(pw)) return true; // aaaaaaaa, abcabcabc
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^a-zA-Z0-9]/].filter((r) => r.test(pw)).length;
  if (classes === 1 && pw.length < 14) return true;
  if (classes === 2 && pw.length < 10) return true;
  // Quase toda uma sequência do teclado ou do alfabeto.
  for (const seq of SEQUENCES) for (let n = 6; n <= seq.length; n++) {
    for (let i = 0; i + n <= seq.length; i++) if (lower.includes(seq.slice(i, i + n)) && pw.length - n < 4) return true;
  }
  return false;
}

export const sha1Hex = (s: string) => crypto.createHash('sha1').update(s, 'utf8').digest('hex').toUpperCase();

/** Quantas vezes a senha (pelo SHA-1) aparece em vazamentos; 0 = nenhuma. */
export async function pwnedCount(sha1: string, fetchFn: typeof fetch = fetch): Promise<number> {
  const res = await fetchFn(PWNED_RANGE_URL + sha1.slice(0, 5), {
    headers: { 'Add-Padding': 'true', 'User-Agent': 'Apollo-Browser' },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const suffix = sha1.slice(5);
  for (const line of (await res.text()).split('\n')) {
    const [s, n] = line.trim().split(':');
    if (s === suffix) return Number(n) || 0; // enchimento vem com 0
  }
  return 0;
}

export interface HealthEntry { item: PasswordHealthItem; password: string }

/**
 * Monta o relatório. `online`: consulta os vazamentos (com até 6 pedidos ao mesmo tempo; cada
 * senha repetida é consultada uma vez só).
 */
export async function checkPasswords(entries: HealthEntry[], online: boolean, fetchFn: typeof fetch = fetch,
  onProgress?: (done: number, total: number) => void): Promise<PasswordHealthReport> {
  const weak: PasswordHealthItem[] = [];
  const byHash = new Map<string, PasswordHealthItem[]>();
  for (const { item, password } of entries) {
    if (isWeak(password)) weak.push(item);
    const h = sha1Hex(password);
    byHash.set(h, [...(byHash.get(h) ?? []), item]);
  }
  const reused = [...byHash.values()].filter((g) => g.length > 1);
  const breached: (PasswordHealthItem & { count: number })[] = [];
  let breachCheck: PasswordHealthReport['breachCheck'] = online ? 'done' : 'skipped';
  if (online) {
    const hashes = [...byHash.keys()];
    let next = 0;
    let done = 0;
    const worker = async () => {
      while (next < hashes.length) {
        const h = hashes[next++];
        const count = await pwnedCount(h, fetchFn);
        if (count > 0) for (const item of byHash.get(h)!) breached.push({ ...item, count });
        onProgress?.(++done, hashes.length);
      }
    };
    try {
      await Promise.all(Array.from({ length: Math.min(6, hashes.length) }, worker));
    } catch {
      breachCheck = 'error';
    }
  }
  const byName = (a: PasswordHealthItem, b: PasswordHealthItem) => a.name.localeCompare(b.name, 'pt-BR');
  return {
    status: 'done',
    checkedAt: Date.now(),
    total: entries.length,
    weak: weak.sort(byName),
    reused: reused.map((g) => g.sort(byName)).sort((a, b) => b.length - a.length),
    breached: breached.sort((a, b) => b.count - a.count || byName(a, b)),
    breachCheck,
    progress: null,
  };
}
