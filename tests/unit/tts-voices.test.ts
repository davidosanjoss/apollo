import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ESPEAK_DATA, VOICES, cachedBytes, ensureVoice, missingBytes, voiceById, voiceFor, type FileInfo, type Voice } from '../../src/main/tts/voices';

const dirs: string[] = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'apollo-voices-')); dirs.push(d); return d; };
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

const sha = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');
/** Voz de mentira (arquivos pequenos) com os hashes certos. */
function fakeVoice(): { voice: Voice; files: Map<string, Buffer>; data: FileInfo } {
  const model = Buffer.from('modelo onnx de teste');
  const data = Buffer.from('dados do espeak-ng de teste');
  const voice = { ...VOICES[0], model: { ...VOICES[0].model, url: 'https://x.test/voz.onnx', size: model.length, sha256: sha(model) } };
  const d = { ...ESPEAK_DATA, url: 'https://x.test/dados.data', size: data.length, sha256: sha(data) };
  return { voice, files: new Map([[voice.model.url, model], [d.url, data]]), data: d };
}

describe('vozes do Piper', () => {
  it('lista fixa: cada arquivo com tamanho e SHA-256, endereço numa revisão fixa', () => {
    for (const f of [ESPEAK_DATA, ...VOICES.map((v) => v.model)]) {
      expect(f.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(f.size).toBeGreaterThan(1e6);
      expect(f.url).toMatch(/^https:\/\/(huggingface\.co\/rhasspy\/piper-voices\/resolve\/[0-9a-f]{40}\/|cdn\.jsdelivr\.net\/npm\/@diffusionstudio\/piper-wasm@1\.0\.0\/)/);
    }
    expect(new Set(VOICES.map((v) => v.lang))).toEqual(new Set(['pt', 'en', 'es']));
  });

  it('os dados do espeak-ng conferem com o pacote instalado (o mesmo arquivo baixado)', () => {
    const file = path.join('node_modules/@diffusionstudio/piper-wasm/build', ESPEAK_DATA.name);
    const b = fs.readFileSync(file);
    expect(b.length).toBe(ESPEAK_DATA.size);
    expect(sha(b)).toBe(ESPEAK_DATA.sha256);
  });

  it('voz pelo idioma da página; sem voz para o idioma, a escolhida (ou a primeira)', () => {
    expect(voiceFor('en').id).toBe('en_US-ljspeech-medium');
    expect(voiceFor('pt').id).toBe('pt_BR-faber-medium');
    expect(voiceFor('de', 'es_ES-davefx-medium').id).toBe('es_ES-davefx-medium');
    expect(voiceFor(null).id).toBe(VOICES[0].id);
    expect(voiceFor('de', 'nao-existe').id).toBe(VOICES[0].id);
    expect(voiceById('nao-existe')).toBeNull();
  });

  it('baixa o que falta, confere o hash e depois usa o que está no disco', async () => {
    const dir = tmp();
    const { voice, files } = fakeVoice();
    // A lista de verdade aponta para os dados de verdade: a voz falsa usa os dela.
    const data = [...files.keys()].find((u) => u.endsWith('.data'))!;
    const fetched: string[] = [];
    const fetchFile = async (url: string) => {
      fetched.push(url);
      const b = url === ESPEAK_DATA.url ? files.get(data)! : files.get(url);
      return { ok: Boolean(b), status: b ? 200 : 404, arrayBuffer: async () => new Uint8Array(b!).buffer };
    };
    // O ESPEAK_DATA verdadeiro tem outro hash: a conferência recusa os dados falsos.
    await expect(ensureVoice(dir, voice, fetchFile)).rejects.toThrow(/não confere/);
    expect(fs.readdirSync(dir).filter((f) => !f.endsWith('.part'))).toEqual([]);
    expect(missingBytes(dir, voice)).toBe(ESPEAK_DATA.size + voice.model.size);
    // Com os dados já no disco (mesmo tamanho), só o modelo é baixado.
    fs.writeFileSync(path.join(dir, ESPEAK_DATA.name), Buffer.alloc(0));
    fs.truncateSync(path.join(dir, ESPEAK_DATA.name), ESPEAK_DATA.size);
    fetched.length = 0;
    const out = await ensureVoice(dir, voice, fetchFile);
    expect(fetched).toEqual([voice.model.url]);
    expect(fs.readFileSync(out.model)).toEqual(files.get(voice.model.url));
    expect(missingBytes(dir, voice)).toBe(0);
    fetched.length = 0;
    await ensureVoice(dir, voice, fetchFile);
    expect(fetched).toEqual([]);
  });

  it('arquivo trocado no servidor (hash diferente) não é guardado', async () => {
    const dir = tmp();
    const { voice } = fakeVoice();
    fs.writeFileSync(path.join(dir, ESPEAK_DATA.name), Buffer.alloc(0));
    fs.truncateSync(path.join(dir, ESPEAK_DATA.name), ESPEAK_DATA.size);
    const evil = Buffer.from('modelo onnx de tEste'); // mesmo tamanho, conteúdo diferente
    const fetchFile = async () => ({ ok: true, status: 200, arrayBuffer: async () => new Uint8Array(evil).buffer });
    await expect(ensureVoice(dir, voice, fetchFile)).rejects.toThrow(/não confere/);
    expect(fs.existsSync(path.join(dir, voice.model.name))).toBe(false);
  });

  it('erro HTTP vira erro de download', async () => {
    const { voice } = fakeVoice();
    await expect(ensureVoice(tmp(), voice, async () => ({ ok: false, status: 503, arrayBuffer: async () => new ArrayBuffer(0) })))
      .rejects.toThrow(/download falhou \(HTTP 503\)/);
  });

  it('espaço ocupado conta só os arquivos completos', () => {
    const dir = tmp();
    expect(cachedBytes(dir)).toBe(0);
    fs.writeFileSync(path.join(dir, ESPEAK_DATA.name), 'pela metade');
    expect(cachedBytes(dir)).toBe(0);
    fs.truncateSync(path.join(dir, ESPEAK_DATA.name), ESPEAK_DATA.size);
    expect(cachedBytes(dir)).toBe(ESPEAK_DATA.size);
  });
});
