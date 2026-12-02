import { describe, expect, it } from 'vitest';
import type { Audio, SpeechEngine } from '../../src/main/tts/engine';
import { SpeechReader } from '../../src/main/tts/speech';
import { VOICES } from '../../src/main/tts/voices';

/** Motor falso: cada síntese fica pendente até o teste resolver (ou falhar). */
function fakeEngine(missing = 0) {
  const calls: { text: string; rate: number; resolve: (a: Audio) => void; reject: (e: Error) => void }[] = [];
  const engine: SpeechEngine = {
    synth: (_v, text, rate) => new Promise((resolve, reject) => calls.push({ text, rate, resolve, reject })),
    missingBytes: () => missing,
    stop: () => {},
  };
  return { engine, calls };
}
const audio = (n = 10): Audio => ({ samples: new Float32Array(n).fill(0.1), sampleRate: 22050 });
const tick = () => new Promise((r) => setTimeout(r, 0));

function setup(sentences = ['Um.', 'Dois.', 'Três.', 'Quatro.'], missing = 0) {
  const { engine, calls } = fakeEngine(missing);
  const sent: { id: number; index: number }[] = [];
  let changes = 0;
  const reader = new SpeechReader(engine, { audio: (id, index) => sent.push({ id, index }), changed: () => { changes++; } });
  reader.start({ tabId: 't1', title: 'Página', sentences, voice: VOICES[0], rate: 1 });
  return { reader, calls, sent, changes: () => changes };
}

describe('SpeechReader (fila da leitura em voz alta)', () => {
  it('sintetiza o primeiro trecho, manda tocar e prepara os próximos dois', async () => {
    const { reader, calls, sent } = setup();
    expect(reader.snapshot()).toMatchObject({ status: 'loading', index: 0, total: 4, sentence: 'Um.', tabId: 't1' });
    expect(calls.map((c) => c.text)).toEqual(['Um.']);
    calls[0].resolve(audio());
    await tick();
    expect(sent).toEqual([{ id: 1, index: 0 }]);
    expect(reader.snapshot()!.status).toBe('playing');
    expect(calls.map((c) => c.text)).toEqual(['Um.', 'Dois.', 'Três.']);
  });

  it('acabou de tocar: manda o próximo (já pronto) sem esperar; no fim, para', async () => {
    const { reader, calls, sent } = setup(['Um.', 'Dois.']);
    calls[0].resolve(audio());
    await tick();
    calls[1].resolve(audio());
    await tick();
    reader.played(1, 0);
    await tick();
    expect(sent.map((s) => s.index)).toEqual([0, 1]);
    expect(reader.snapshot()).toMatchObject({ index: 1, status: 'playing' });
    reader.played(1, 1);
    expect(reader.snapshot()).toBeNull();
  });

  it('aviso atrasado de outra leitura ou de outro trecho é ignorado', async () => {
    const { reader, calls } = setup();
    calls[0].resolve(audio());
    await tick();
    reader.played(99, 0);
    reader.played(1, 2);
    expect(reader.snapshot()!.index).toBe(0);
  });

  it('pular para a frente e para trás; nos limites, fica', async () => {
    const { reader, calls, sent } = setup();
    calls[0].resolve(audio());
    await tick();
    for (const c of calls.slice(1)) c.resolve(audio());
    await tick();
    reader.skip(1);
    await tick();
    expect(sent.at(-1)).toEqual({ id: 1, index: 1 });
    reader.skip(-1);
    reader.skip(-1);
    await tick();
    expect(reader.snapshot()!.index).toBe(0);
    reader.skip(1); reader.skip(1); reader.skip(1); reader.skip(1);
    await tick();
    expect(reader.snapshot()!.index).toBe(3);
  });

  it('pausar e continuar só mudam o estado (o áudio pausa na UI)', async () => {
    const { reader, calls } = setup();
    calls[0].resolve(audio());
    await tick();
    reader.pause();
    expect(reader.snapshot()!.status).toBe('paused');
    reader.resume();
    expect(reader.snapshot()!.status).toBe('playing');
  });

  it('pausado e pulando: continua pausado (o trecho novo chega, mas não toca)', async () => {
    const { reader, calls, sent } = setup();
    calls[0].resolve(audio());
    await tick();
    reader.pause();
    reader.skip(1);
    calls[1].resolve(audio());
    await tick();
    expect(sent.at(-1)).toEqual({ id: 1, index: 1 });
    expect(reader.snapshot()!.status).toBe('paused');
  });

  it('nova velocidade vale para os próximos trechos (sintetizados de novo)', async () => {
    const { reader, calls } = setup();
    calls[0].resolve(audio());
    await tick();
    reader.setRate(1.5);
    expect(reader.snapshot()!.rate).toBe(1.5);
    expect(calls.slice(3).map((c) => [c.text, c.rate])).toEqual([['Dois.', 1.5], ['Três.', 1.5]]);
  });

  it('falha ao baixar: mostra o erro; "continuar" tenta de novo o mesmo trecho', async () => {
    const { reader, calls, sent } = setup(['Um.'], 80e6);
    expect(reader.snapshot()).toMatchObject({ status: 'downloading', downloadMb: 80 });
    calls[0].reject(new Error('download falhou (HTTP 503)'));
    await tick();
    expect(reader.snapshot()).toMatchObject({ status: 'error', error: expect.stringMatching(/baixar a voz/) });
    reader.resume();
    expect(calls).toHaveLength(2);
    calls[1].resolve(audio());
    await tick();
    expect(sent).toEqual([{ id: 1, index: 0 }]);
    expect(reader.snapshot()).toMatchObject({ status: 'playing', error: null, downloadMb: 0 });
  });

  it('parar: síntese que chega depois não toca; nova leitura tem outro id', async () => {
    const { reader, calls, sent } = setup();
    reader.stop();
    calls[0].resolve(audio());
    await tick();
    expect(sent).toEqual([]);
    expect(reader.snapshot()).toBeNull();
    reader.start({ tabId: 't2', title: 'Outra', sentences: ['Oi.'], voice: VOICES[0], rate: 1 });
    expect(reader.snapshot()).toMatchObject({ id: 2, tabId: 't2' });
  });

  it('trecho que vira silêncio (só símbolos) é pulado', async () => {
    const { reader, calls, sent } = setup(['Um.', 'Dois.']);
    calls[0].resolve(audio(0));
    await tick();
    expect(reader.snapshot()!.index).toBe(1);
    calls[1].resolve(audio());
    await tick();
    expect(sent).toEqual([{ id: 1, index: 1 }]);
  });

  it('sem texto: não começa', () => {
    const { engine } = fakeEngine();
    const reader = new SpeechReader(engine, { audio: () => {}, changed: () => {} });
    reader.start({ tabId: 't', title: '', sentences: [], voice: VOICES[0], rate: 1 });
    expect(reader.snapshot()).toBeNull();
  });
});
