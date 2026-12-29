// Casos do Bitwarden compartilhados com o Android (android/app/src/test/.../VaultTest.kt):
// se a lógica do computador mudar, este teste avisa que o celular precisa acompanhar.
import { readFileSync } from 'node:fs';
import { argon2id } from 'hash-wasm';
import { describe, expect, it } from 'vitest';
import { makeMasterKey } from '../../src/main/vault/crypto';
import { loginsFor } from '../../src/main/vault/match';
import { decideSave } from '../../src/main/vault/save';
import { parseTotp, totp } from '../../src/main/vault/totp';
import { UnlockedVault } from '../../src/main/vault/vault';
import { effectiveRpId } from '../../src/main/vault/webauthn';

const d = JSON.parse(readFileSync('tests/fixtures/vault-cases.json', 'utf8'));

describe('casos do Bitwarden compartilhados com o Android', () => {
  it('Argon2id e chave mestra', async () => {
    const a = d.argon2;
    expect(await argon2id({ password: a.password, salt: a.salt, iterations: a.iterations, memorySize: a.memoryKiB, parallelism: a.parallelism, hashLength: a.length, outputType: 'hex' })).toBe(a.hex);
    const m = d.masterKey;
    expect((await makeMasterKey(m.password, m.email, m.argon2id.kdf)).toString('hex')).toBe(m.argon2id.hex);
    expect((await makeMasterKey(m.password, m.email, m.pbkdf2.kdf)).toString('hex')).toBe(m.pbkdf2.hex);
  });

  it('cofre aberto, logins de cada página, salvar/atualizar e código', async () => {
    const v = UnlockedVault.open(d.sync, await makeMasterKey(d.masterKey.password, d.masterKey.email, d.masterKey.pbkdf2.kdf));
    expect(v.skipped).toBe(d.skipped);
    expect(v.logins.map((l) => ({ id: l.id, name: l.name, username: l.username, uris: l.uris, hasTotp: l.hasTotp, organizationId: l.organizationId, password: v.password(l.id), passkeys: l.passkeys })))
      .toEqual(d.logins);
    for (const m of d.matches) expect(loginsFor(v.logins, m.url).map((l) => l.id), m.url).toEqual(m.ids);
    for (const s of d.saves) expect(decideSave(v.logins, (id) => v.password(id), s.url, s.username, s.password)).toEqual(s.decision);
    expect(totp(parseTotp(d.totp.secret), d.totp.now).code).toBe(d.totp.code);
    expect(totp(parseTotp(d.totp.otpauth), d.totp.now).code).toBe(d.totp.code2);
  });

  it('quem pode usar passkeys de qual domínio', () => {
    for (const r of d.rpIds) expect(effectiveRpId(r.origin, r.rpId ?? undefined), `${r.origin} ${r.rpId}`).toBe(r.expected);
  });
});
