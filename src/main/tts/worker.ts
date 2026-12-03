// Thread da leitura em voz alta: o fonemizador do Piper (espeak-ng em WASM) transforma o texto em
// fonemas e o modelo da voz (ONNX, rodando no onnxruntime-web em WASM) transforma os fonemas em
// áudio. Nada aqui acessa a rede: os arquivos chegam prontos e conferidos pelo processo principal.
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parentPort } from 'node:worker_threads';
import * as ort from 'onnxruntime-web';

interface PhonemizeModule { callMain(args: string[]): void }
type CreatePhonemize = (opts: { print: (s: string) => void; printErr: (s: string) => void; locateFile: (f: string) => string }) => Promise<PhonemizeModule>;

export type WorkerRequest =
  | { id: number; op: 'init'; dir: string; dataFile: string }
  | { id: number; op: 'voice'; modelFile: string }
  | { id: number; op: 'synth'; text: string; espeak: string; scales: [number, number, number] };

export type WorkerReply = { id: number; result?: unknown; error?: string };

let phonemizer: PhonemizeModule | null = null;
let printed: string[] = [];
let session: ort.InferenceSession | null = null;
let sessionFile: string | null = null;

async function init(dir: string, dataFile: string): Promise<void> {
  // O .js do fonemizador vem do pacote como está (gerado pelo Emscripten), ao lado deste arquivo.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const create = require(path.join(dir, 'piper_phonemize.js')) as CreatePhonemize;
  phonemizer = await create({
    print: (s) => printed.push(s),
    printErr: () => {},
    locateFile: (f) => (f.endsWith('.data') ? dataFile : path.join(dir, f)),
  });
  ort.env.wasm.wasmPaths = pathToFileURL(`${dir}${path.sep}`).href;
  ort.env.wasm.numThreads = Math.max(1, Math.min(4, Math.floor(os.availableParallelism() / 2)));
  ort.env.logLevel = 'error';
}

async function voice(modelFile: string): Promise<void> {
  if (sessionFile === modelFile && session) return;
  await session?.release();
  session = null;
  sessionFile = null;
  session = await ort.InferenceSession.create(modelFile, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  sessionFile = modelFile;
}

function phonemize(text: string, espeak: string): number[] {
  if (!phonemizer) throw new Error('fonemizador não iniciado');
  printed = [];
  phonemizer.callMain(['-l', espeak, '--input', JSON.stringify([{ text }]), '--espeak_data', '/espeak-ng-data']);
  const ids = printed.flatMap((line) => {
    try { return (JSON.parse(line) as { phoneme_ids?: number[] }).phoneme_ids ?? []; } catch { return []; }
  });
  return ids;
}

async function synth(text: string, espeak: string, scales: [number, number, number]): Promise<Float32Array> {
  if (!session) throw new Error('voz não carregada');
  const ids = phonemize(text, espeak);
  if (ids.length < 3) return new Float32Array(0);
  const feeds: Record<string, ort.Tensor> = {
    input: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
    input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]),
    scales: new ort.Tensor('float32', Float32Array.from(scales), [3]),
  };
  const out = await session.run(feeds);
  const data = out.output.data as Float32Array;
  return new Float32Array(data); // cópia própria (o buffer do ORT é reaproveitado)
}

parentPort?.on('message', async (msg: WorkerRequest) => {
  try {
    let result: unknown;
    if (msg.op === 'init') result = await init(msg.dir, msg.dataFile);
    else if (msg.op === 'voice') result = await voice(msg.modelFile);
    else {
      const pcm = await synth(msg.text, msg.espeak, msg.scales);
      parentPort!.postMessage({ id: msg.id, result: pcm } satisfies WorkerReply, [pcm.buffer as ArrayBuffer]);
      return;
    }
    parentPort!.postMessage({ id: msg.id, result } satisfies WorkerReply);
  } catch (err) {
    parentPort!.postMessage({ id: msg.id, error: (err as Error)?.message ?? String(err) } satisfies WorkerReply);
  }
});
