// "Ler depois" offline: onde ficam as cópias e a limpeza.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { OFFLINE_ERRORS, OfflineCopies } from '../../src/main/reading-offline';
import { tempDir } from '../helpers';

describe('OfflineCopies', () => {
  it('arquivo por id (sem fugir da pasta) e reconhece a URL da cópia', () => {
    const d = tempDir();
    try {
      const c = new OfflineCopies(path.join(d.dir, 'reading-offline'));
      expect(c.fileOf('../../x')).toBe(path.join(d.dir, 'reading-offline', 'x.mhtml'));
      expect(c.isCopyUrl(c.urlOf('abc'))).toBe(true);
      expect(c.isCopyUrl('https://site.com/abc.mhtml')).toBe(false);
      expect(c.isCopyUrl(`file://${d.dir}/outra/abc.mhtml`)).toBe(false);
    } finally { d.cleanup(); }
  });

  it('prune apaga cópias de itens que não existem mais', () => {
    const d = tempDir();
    try {
      const c = new OfflineCopies(d.dir);
      for (const id of ['a', 'b', 'c']) fs.writeFileSync(c.fileOf(id), 'x');
      c.prune(new Set(['b']));
      expect(fs.readdirSync(d.dir)).toEqual(['b.mhtml']);
      c.remove('b');
      expect(c.has('b')).toBe(false);
    } finally { d.cleanup(); }
  });

  it('só erros de rede abrem a cópia (não 404, não bloqueio)', () => {
    expect(OFFLINE_ERRORS.has(-106)).toBe(true); // INTERNET_DISCONNECTED
    expect(OFFLINE_ERRORS.has(-105)).toBe(true); // NAME_NOT_RESOLVED
    expect(OFFLINE_ERRORS.has(-20)).toBe(false); // BLOCKED_BY_CLIENT
    expect(OFFLINE_ERRORS.has(-3)).toBe(false); // ABORTED
  });
});
