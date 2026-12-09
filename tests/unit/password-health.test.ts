import { describe, expect, it } from 'vitest';
import { checkPasswords, isWeak, pwnedCount, sha1Hex } from '../../src/main/vault/health';

const item = (id: string) => ({ id, name: id, username: `${id}@x`, url: `https://${id}.com/` });

/** Serviço falso de k-anonimato: responde com os finais dos hashes "vazados" (e enchimento). */
function fakePwned(leaked: Record<string, number>, seen: string[] = []) {
  return (async (url: string) => {
    const prefix = String(url).slice(-5);
    seen.push(prefix);
    const lines = Object.entries(leaked).map(([pw, n]) => [sha1Hex(pw), n] as const)
      .filter(([h]) => h.startsWith(prefix)).map(([h, n]) => `${h.slice(5)}:${n}`);
    lines.push('0000000000000000000000000000000000A:0'); // enchimento
    return new Response(lines.join('\r\n'));
  }) as unknown as typeof fetch;
}

describe('senhas fracas', () => {
  it.each(['123456', 'senha123', 'Flamengo2024', 'aaaaaaaaaa', 'abcabcabcabc', 'qwertyuiop1', 'curta1!', 'somenteletras'])('%s é fraca', (pw) => {
    expect(isWeak(pw)).toBe(true);
  });
  it.each(['correto-cavalo-bateria-grampo', 'xK9#mPq2$vL7', 'Tr0ub4dor&3x!', 'v8Nq4Lr2pZ7w'])('%s não é fraca', (pw) => {
    expect(isWeak(pw)).toBe(false);
  });
});

describe('vazamentos (Have I Been Pwned)', () => {
  it('só os 5 primeiros caracteres do hash saem; o resto é comparado aqui', async () => {
    const seen: string[] = [];
    const h = sha1Hex('vazada!');
    expect(await pwnedCount(h, fakePwned({ 'vazada!': 42 }, seen))).toBe(42);
    expect(seen).toEqual([h.slice(0, 5)]);
    expect(await pwnedCount(sha1Hex('segura-e-longa-9#'), fakePwned({ 'vazada!': 42 }))).toBe(0);
  });
});

describe('relatório', () => {
  it('fracas, repetidas (agrupadas) e vazadas; cada senha consultada uma vez', async () => {
    const seen: string[] = [];
    const r = await checkPasswords([
      { item: item('a'), password: '123456' },
      { item: item('b'), password: 'Repetida#Forte9' },
      { item: item('c'), password: 'Repetida#Forte9' },
      { item: item('d'), password: 'xK9#mPq2$vL7' },
    ], true, fakePwned({ '123456': 1000, 'Repetida#Forte9': 3 }, seen));
    expect(r.total).toBe(4);
    expect(r.weak.map((i) => i.id)).toEqual(['a']);
    expect(r.reused.map((g) => g.map((i) => i.id))).toEqual([['b', 'c']]);
    expect(r.breached.map((i) => [i.id, i.count])).toEqual([['a', 1000], ['b', 3], ['c', 3]]);
    expect(seen).toHaveLength(3); // 3 senhas diferentes
    expect(JSON.stringify(r)).not.toContain('Repetida#Forte9'); // a senha nunca vai no relatório
  });

  it('sem consulta online: não pede nada; serviço fora do ar: marca o erro e mantém o resto', async () => {
    const off = await checkPasswords([{ item: item('a'), password: '123456' }], false, (() => { throw new Error('não devia'); }) as unknown as typeof fetch);
    expect(off.breachCheck).toBe('skipped');
    expect(off.weak).toHaveLength(1);
    const down = await checkPasswords([{ item: item('a'), password: '123456' }], true, (async () => new Response('', { status: 503 })) as unknown as typeof fetch);
    expect(down.breachCheck).toBe('error');
    expect(down.weak).toHaveLength(1);
  });
});
