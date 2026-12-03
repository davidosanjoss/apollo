// Motor da leitura em voz alta: o Piper (WASM) numa thread separada (worker_threads), para o
// navegador não travar enquanto fala. A thread nasce na primeira leitura e é encerrada depois de
// um tempo parada (a voz ocupa ~300 MB de memória enquanto carregada).
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { ensureVoice, missingBytes, type Fetch, type Voice } from './voices';
import type { WorkerReply, WorkerRequest } from './worker';

const IDLE_MS = 3 * 60_000;

export interface Audio { samples: Float32Array; sampleRate: number }

/** O que a leitura precisa do motor (o falso dos testes implementa o mesmo). */
export interface SpeechEngine {
  /** Sintetiza um trecho. `rate` 1 = normal, 2 = duas vezes mais rápido. */
  synth(voice: Voice, text: string, rate: number): Promise<Audio>;
  /** Bytes que faltam baixar para usar a voz. */
  missingBytes(voice: Voice): number;
  stop(): void;
}

export interface EngineDeps {
  /** Pasta com tts-worker.js, o fonemizador e o .wasm do ONNX (fora do asar no app empacotado). */
  workerDir: string;
  voicesDir: string;
  fetchFile: Fetch;
  onDownload?: (bytes: number) => void;
}

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void };
type Request = WorkerRequest extends infer R ? R extends unknown ? Omit<R, 'id'> : never : never;

export class PiperEngine implements SpeechEngine {
  private worker: Worker | null = null;
  private ready: Promise<void> | null = null;
  private voice: string | null = null;
  private seq = 0;
  private readonly pending = new Map<number, Pending>();
  private queue: Promise<unknown> = Promise.resolve();
  private idle: NodeJS.Timeout | null = null;

  constructor(private readonly deps: EngineDeps) {}

  missingBytes(voice: Voice): number { return missingBytes(this.deps.voicesDir, voice); }

  /** Um trecho por vez (fila): a thread só faz uma síntese de cada vez. */
  synth(voice: Voice, text: string, rate: number): Promise<Audio> {
    const run = this.queue.then(() => this.run(voice, text, rate));
    this.queue = run.catch(() => {});
    return run;
  }

  private async run(voice: Voice, text: string, rate: number): Promise<Audio> {
    if (this.idle) clearTimeout(this.idle);
    try {
      const files = await ensureVoice(this.deps.voicesDir, voice, this.deps.fetchFile, this.deps.onDownload);
      await this.start(files.data);
      if (this.voice !== voice.id) {
        await this.call({ op: 'voice', modelFile: files.model });
        this.voice = voice.id;
      }
      const [noise, length, noiseW] = voice.inference;
      const r = Math.min(3, Math.max(0.5, rate));
      const samples = await this.call({ op: 'synth', text, espeak: voice.espeak, scales: [noise, length / r, noiseW] }) as Float32Array;
      return { samples, sampleRate: voice.sampleRate };
    } finally {
      this.idle = setTimeout(() => this.stop(), IDLE_MS);
      this.idle.unref?.();
    }
  }

  private start(dataFile: string): Promise<void> {
    if (this.ready) return this.ready;
    const w = new Worker(path.join(this.deps.workerDir, 'tts-worker.js'));
    this.worker = w;
    w.on('message', ({ id, result, error }: WorkerReply) => {
      const p = this.pending.get(id);
      if (!p) return;
      this.pending.delete(id);
      if (error) p.reject(new Error(error)); else p.resolve(result);
    });
    const fail = (err: Error) => {
      if (this.worker !== w) return; // thread antiga (já trocada): não mexe no estado da nova
      for (const p of this.pending.values()) p.reject(err);
      this.pending.clear();
      this.reset();
    };
    w.on('error', fail);
    w.on('exit', () => fail(new Error('a voz fechou')));
    this.ready = this.call({ op: 'init', dir: this.deps.workerDir, dataFile }).then(() => {}, (err) => { this.stop(); throw err; });
    return this.ready;
  }

  private call(req: Request): Promise<unknown> {
    const w = this.worker;
    if (!w) return Promise.reject(new Error('voz parada'));
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      w.postMessage({ ...req, id });
    });
  }

  private reset(): void {
    this.worker = null;
    this.ready = null;
    this.voice = null;
  }

  /** Libera a thread e a voz da memória (voltam na próxima leitura). */
  stop(): void {
    if (this.idle) clearTimeout(this.idle);
    const w = this.worker;
    this.reset();
    if (w) void w.terminate();
  }
}
