// Motor da tradução local: o Bergamot (WASM) numa thread separada (worker_threads), para o
// navegador não travar enquanto traduz. A thread nasce na primeira tradução e é encerrada
// depois de alguns minutos parada (os modelos ocupam ~100 MB de memória).
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { loadModel, route, type Fetch, type Pair } from './models';

/** Parada por este tempo, a thread e os modelos saem da memória. */
const IDLE_MS = 5 * 60_000;

export interface EngineDeps {
  /** Pasta com translator-worker.js e o .wasm (fora do asar no app empacotado). */
  workerDir: string;
  /** Pasta onde os modelos baixados ficam. */
  modelsDir: string;
  fetchFile: Fetch;
  /** Download de modelo em andamento: bytes recebidos agora. */
  onDownload?: (bytes: number) => void;
}

export class TranslationEngine {
  private worker: Worker | null = null;
  private ready: Promise<void> | null = null;
  private loaded = new Set<string>();
  private seq = 0;
  private readonly pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  private queue: Promise<unknown> = Promise.resolve();
  private idle: NodeJS.Timeout | null = null;

  constructor(private readonly deps: EngineDeps) {}

  /** Traduz textos simples (sem HTML), na ordem. Uma tradução por vez (fila). */
  translate(from: string, to: string, texts: string[]): Promise<string[]> {
    const pairs = route(from, to);
    if (!pairs) return Promise.reject(new Error(`sem tradução de ${from} para ${to}`));
    const run = this.queue.then(() => this.run(pairs, texts));
    this.queue = run.catch(() => {});
    return run;
  }

  private async run(pairs: Pair[], texts: string[]): Promise<string[]> {
    if (this.idle) clearTimeout(this.idle);
    try {
      await this.start();
      for (const p of pairs) {
        const k = `${p.from}${p.to}`;
        if (this.loaded.has(k)) continue;
        const buffers = await loadModel(this.deps.modelsDir, p, this.deps.fetchFile, this.deps.onDownload);
        await this.call('loadTranslationModel', [p, buffers]);
        this.loaded.add(k);
      }
      if (!texts.length) return [];
      const out = await this.call('translate', [{ models: pairs, texts: texts.map((text) => ({ text, html: false, qualityScores: false })) }]) as
        { target: { text: string } }[];
      return out.map((r) => r.target.text);
    } finally {
      this.idle = setTimeout(() => this.stop(), IDLE_MS);
      this.idle.unref?.();
    }
  }

  private start(): Promise<void> {
    if (this.ready) return this.ready;
    const w = new Worker(path.join(this.deps.workerDir, 'translator-worker.js'));
    this.worker = w;
    w.on('message', ({ id, result, error }: { id: number; result?: unknown; error?: { message: string } }) => {
      const p = this.pending.get(id);
      if (!p) return;
      this.pending.delete(id);
      if (error) p.reject(new Error(error.message)); else p.resolve(result);
    });
    const fail = (err: Error) => {
      if (this.worker !== w) return; // thread antiga (já trocada): não mexe no estado da nova
      for (const p of this.pending.values()) p.reject(err);
      this.pending.clear();
      this.reset();
    };
    w.on('error', fail);
    w.on('exit', () => fail(new Error('o tradutor fechou')));
    this.ready = this.call('initialize', [{ cacheSize: 0, useNativeIntGemm: false }]).then(() => {}, (err) => { this.stop(); throw err; });
    return this.ready;
  }

  private call(name: string, args: unknown[]): Promise<unknown> {
    const w = this.worker;
    if (!w) return Promise.reject(new Error('tradutor parado'));
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      w.postMessage({ id, name, args });
    });
  }

  private reset(): void {
    this.worker = null;
    this.ready = null;
    this.loaded.clear();
  }

  /** Libera a thread e os modelos da memória (voltam na próxima tradução). */
  stop(): void {
    const w = this.worker;
    this.reset();
    if (w) void w.terminate();
  }
}
