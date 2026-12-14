import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { patchTranslatorWorker } from '../../scripts/translate-worker.mjs';

const original = readFileSync('node_modules/@browsermt/bergamot-translator/worker/translator-worker.js', 'utf8');

describe('worker da tradução (Bergamot)', () => {
  // Regressão: no Windows o .wasm era aberto em "C:\C:\...\bergamot-translator-worker.wasm" (ENOENT)
  // porque o pacote monta `file://${__filename}` e lê url.pathname ("/C:/...").
  it('regressão: o caminho do .wasm vem de pathToFileURL/fileURLToPath', () => {
    expect(new URL('file://C:\\apollo\\w.js').pathname).toBe('/C:/apollo/w.js'); // o erro, como era
    const out = patchTranslatorWorker(original);
    expect(out).not.toContain('file://${__filename}');
    expect(out).not.toContain('readFile(url.pathname)');
    expect(out).toContain("require('node:url').pathToFileURL(__filename)");
    expect(out).toContain("readFile(require('node:url').fileURLToPath(url))");
  });

  it('o build falha se o pacote mudar (em vez de seguir sem a correção)', () => {
    expect(() => patchTranslatorWorker('outro código')).toThrow(/mudou/);
  });
});
