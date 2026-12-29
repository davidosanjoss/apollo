// Casos compartilhados com o app Android (android/app/src/test/.../SyncCryptoTest.kt e
// SyncMergeTest.kt): os dois lados precisam abrir o mesmo arquivo e mesclar igual.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { deriveKey, open } from '../../src/main/sync/crypto';
import { diff, merge3, type SyncData } from '../../src/main/sync/merge';

const fixture = (name: string) => JSON.parse(fs.readFileSync(path.join(__dirname, '../fixtures', name), 'utf8'));

describe('sincronização: casos compartilhados com o Android', () => {
  it('arquivo cifrado de referência abre e a chave confere', async () => {
    const c = fixture('sync-crypto.json');
    const key = await deriveKey(c.passphrase, Buffer.from(c.salt, 'base64'));
    expect(key.toString('hex')).toBe(c.key);
    expect(await open(Buffer.from(c.envelope), c.passphrase)).toEqual(c.value);
  });

  const cases = fixture('sync-merge-cases.json') as { name: string; base: SyncData; local: SyncData; remote: SyncData; prefer: 'local' | 'remote'; merged: SyncData; diff: unknown }[];
  it.each(cases.map((c) => [c.name, c] as const))('mesclagem: %s', (_n, c) => {
    const merged = merge3(c.base, c.local, c.remote, c.prefer);
    expect(merged).toEqual(c.merged);
    expect(diff(c.local, merged)).toEqual(c.diff);
  });
});
