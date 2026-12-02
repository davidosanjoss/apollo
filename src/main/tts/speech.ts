// A leitura em andamento: a fila de trechos, qual está tocando e os próximos já sintetizados.
// O áudio toca na UI (Web Audio); ela avisa quando cada trecho acabou e o próximo é mandado.
// Sem Electron: o motor e o envio do áudio são injetados (testável com um motor falso).
import type { Audio, SpeechEngine } from './engine';
import type { Voice } from './voices';
import type { SpeechInfo } from '../../shared/types';

/** Trechos sintetizados à frente do que está tocando. */
const AHEAD = 2;

export type SpeechStatus = SpeechInfo['status'];

export interface SpeechOptions {
  tabId: string;
  title: string;
  sentences: string[];
  voice: Voice;
  rate: number;
}

export interface SpeechOutput {
  /** Mandar o áudio do trecho `index` para tocar (substitui o que estiver tocando). */
  audio(id: number, index: number, audio: Audio): void;
  /** O estado mudou (mostrar na UI). */
  changed(): void;
}

interface Run {
  id: number;
  opts: SpeechOptions;
  index: number;
  status: SpeechStatus;
  error: string | null;
  downloadMb: number;
  /** Áudios prontos (ou a caminho) por trecho; a chave inclui a velocidade. */
  cache: Map<number, Promise<Audio>>;
  /** O trecho atual já foi mandado para tocar. */
  sent: boolean;
}

export class SpeechReader {
  private run: Run | null = null;
  private seq = 0;

  constructor(private readonly engine: SpeechEngine, private readonly out: SpeechOutput) {}

  snapshot(): SpeechInfo | null {
    const r = this.run;
    if (!r) return null;
    return { id: r.id, status: r.status, tabId: r.opts.tabId, title: r.opts.title, index: r.index, total: r.opts.sentences.length,
      sentence: r.opts.sentences[r.index] ?? '', voice: r.opts.voice.name, rate: r.opts.rate, downloadMb: r.downloadMb, error: r.error };
  }

  get tabId(): string | null { return this.run?.opts.tabId ?? null; }

  start(opts: SpeechOptions): void {
    this.stop(false);
    if (!opts.sentences.length) return;
    const missing = this.engine.missingBytes(opts.voice);
    this.run = { id: ++this.seq, opts, index: 0, status: missing > 0 ? 'downloading' : 'loading', error: null,
      downloadMb: Math.ceil(missing / 1e6), cache: new Map(), sent: false };
    this.out.changed();
    this.advance();
  }

  /** A UI terminou de tocar o trecho `index` da leitura `id`. */
  played(id: number, index: number): void {
    const r = this.run;
    if (!r || r.id !== id || r.index !== index) return; // aviso atrasado (pulou ou parou)
    r.cache.delete(index);
    if (index + 1 >= r.opts.sentences.length) { this.stop(); return; }
    this.goTo(index + 1);
  }

  pause(): void {
    const r = this.run;
    if (!r || r.status !== 'playing') return;
    r.status = 'paused';
    this.out.changed();
  }

  resume(): void {
    const r = this.run;
    if (!r) return;
    if (r.status === 'paused') { r.status = 'playing'; this.out.changed(); return; }
    if (r.status === 'error') { r.error = null; r.cache.clear(); this.goTo(r.index); }
  }

  /** Volta (-1) ou avança (+1) um trecho. */
  skip(delta: number): void {
    const r = this.run;
    if (!r) return;
    const to = Math.max(0, Math.min(r.opts.sentences.length - 1, r.index + delta));
    if (to !== r.index) this.goTo(to);
  }

  /** Nova velocidade: vale a partir do próximo trecho (o que está tocando termina como está). */
  setRate(rate: number): void {
    const r = this.run;
    if (!r || r.opts.rate === rate) return;
    r.opts = { ...r.opts, rate };
    for (const k of [...r.cache.keys()]) if (k !== r.index) r.cache.delete(k);
    this.out.changed();
    this.prefetch(r);
  }

  stop(notify = true): void {
    if (!this.run) return;
    this.run = null;
    if (notify) this.out.changed();
  }

  private goTo(index: number): void {
    const r = this.run!;
    r.index = index;
    r.sent = false;
    for (const k of [...r.cache.keys()]) if (k < index || k > index + AHEAD) r.cache.delete(k);
    if (r.status !== 'paused' && r.status !== 'downloading') r.status = r.cache.has(index) ? r.status : 'loading';
    this.out.changed();
    this.advance();
  }

  private synth(r: Run, index: number): Promise<Audio> {
    let p = r.cache.get(index);
    if (!p) {
      p = this.engine.synth(r.opts.voice, r.opts.sentences[index], r.opts.rate);
      p.catch(() => {});
      r.cache.set(index, p);
    }
    return p;
  }

  private prefetch(r: Run): void {
    for (let i = r.index + 1; i <= Math.min(r.opts.sentences.length - 1, r.index + AHEAD); i++) void this.synth(r, i);
  }

  /** Garante o áudio do trecho atual, manda tocar e já prepara os próximos. */
  private advance(): void {
    const r = this.run!;
    const index = r.index;
    this.synth(r, index).then((audio) => {
      if (this.run !== r || r.index !== index || r.sent) return;
      r.sent = true;
      r.downloadMb = 0;
      if (r.status !== 'paused') r.status = 'playing';
      if (!audio.samples.length) { this.played(r.id, index); return; } // trecho sem som (só símbolos)
      this.out.audio(r.id, index, audio);
      this.out.changed();
      this.prefetch(r);
    }, (err: Error) => {
      if (this.run !== r || r.index !== index) return;
      r.status = 'error';
      r.cache.delete(index);
      r.error = /download|HTTP|hash|fetch|net::/i.test(err.message)
        ? 'Não foi possível baixar a voz. Confira a internet e tente de novo.'
        : 'A leitura em voz alta falhou neste trecho.';
      this.out.changed();
    });
  }
}
