// Vozes da leitura em voz alta (Piper, local). O código (fonemizador e motor ONNX em WASM) vem
// com o Apollo; os dados são baixados na primeira leitura e conferidos pelo SHA-256 desta lista
// (o servidor não consegue trocar o arquivo): os dados do espeak-ng (fonemas, uma vez só) e o
// modelo de cada voz. Ficam no perfil.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface FileInfo { url: string; name: string; size: number; sha256: string }

export interface Voice {
  id: string;
  /** Idioma da voz (o da página escolhe a voz). */
  lang: string;
  name: string;
  /** Voz do espeak-ng usada para os fonemas. */
  espeak: string;
  sampleRate: number;
  /** noise_scale, length_scale, noise_w (do .onnx.json da voz). */
  inference: [number, number, number];
  /** Licença do conjunto de gravações. */
  license: string;
  model: FileInfo;
}

/** Repositório oficial das vozes do Piper, numa revisão fixa. */
const VOICES_BASE = 'https://huggingface.co/rhasspy/piper-voices/resolve/670c4b326e8dfbdbbe6c14a9c5f56d4bb93dcd05';

/** Dados do espeak-ng do fonemizador (o mesmo arquivo do pacote @diffusionstudio/piper-wasm 1.0.0). */
export const ESPEAK_DATA: FileInfo = {
  url: 'https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize.data',
  name: 'piper_phonemize.data',
  size: 18077249,
  sha256: '29f1025eb23a5b5c192cd14a6efbce4509402ff265405072ee6f7d1a09b78f8c',
};

export const VOICES: Voice[] = [
  {
    id: 'pt_BR-faber-medium', lang: 'pt', name: 'Faber (português do Brasil)', espeak: 'pt-br', sampleRate: 22050,
    inference: [0.5, 1, 0.333], license: 'CC0',
    model: { url: `${VOICES_BASE}/pt/pt_BR/faber/medium/pt_BR-faber-medium.onnx`, name: 'pt_BR-faber-medium.onnx', size: 63221984,
      sha256: '75e913eb463db0b6ac7ddf68d3e4c9ac19ace36dc3b710a81039b448352b8ffc' },
  },
  {
    id: 'en_US-ljspeech-medium', lang: 'en', name: 'LJSpeech (inglês)', espeak: 'en', sampleRate: 22050,
    inference: [0.667, 1, 0.333], license: 'domínio público',
    model: { url: `${VOICES_BASE}/en/en_US/ljspeech/medium/en_US-ljspeech-medium.onnx`, name: 'en_US-ljspeech-medium.onnx', size: 63531379,
      sha256: '6f52a751e2349abe7a76735eb09dc1875298c77ea2342ffd2fef79ff81b87f22' },
  },
  {
    id: 'es_ES-davefx-medium', lang: 'es', name: 'Davefx (espanhol)', espeak: 'es', sampleRate: 22050,
    inference: [0.5, 1, 0.333], license: 'CC0',
    model: { url: `${VOICES_BASE}/es/es_ES/davefx/medium/es_ES-davefx-medium.onnx`, name: 'es_ES-davefx-medium.onnx', size: 63221984,
      sha256: 'd2c9224e122321aac3c33343957fff4d0f465226cb74c66b0f520ca3f8c0dd07' },
  },
];

export const DEFAULT_VOICE = VOICES[0].id;

export const voiceById = (id: string): Voice | null => VOICES.find((v) => v.id === id) ?? null;

/** Voz do idioma da página; sem voz para ele, a voz padrão escolhida. */
export function voiceFor(lang: string | null, fallback: string = DEFAULT_VOICE): Voice {
  return VOICES.find((v) => v.lang === lang) ?? voiceById(fallback) ?? VOICES[0];
}

const filesOf = (v: Voice): FileInfo[] => [ESPEAK_DATA, v.model];
export const fileOf = (dir: string, f: FileInfo) => path.join(dir, f.name);
const isCached = (dir: string, f: FileInfo) => {
  try { return fs.statSync(fileOf(dir, f)).size === f.size; } catch { return false; }
};

/** Quanto falta baixar para usar a voz (bytes; 0 = está tudo no computador). */
export function missingBytes(dir: string, v: Voice): number {
  return filesOf(v).filter((f) => !isCached(dir, f)).reduce((n, f) => n + f.size, 0);
}

/** Espaço ocupado pelas vozes baixadas (bytes). */
export function cachedBytes(dir: string): number {
  return [ESPEAK_DATA, ...VOICES.map((v) => v.model)].filter((f) => isCached(dir, f)).reduce((n, f) => n + f.size, 0);
}

export type Fetch = (url: string) => Promise<{ ok: boolean; status: number; arrayBuffer(): Promise<ArrayBuffer> }>;

/** Baixa (se faltar) os arquivos da voz e devolve onde ficaram. `onBytes` avisa o progresso. */
export async function ensureVoice(dir: string, v: Voice, fetchFile: Fetch, onBytes: (n: number) => void = () => {}): Promise<{ data: string; model: string }> {
  for (const f of filesOf(v)) {
    if (isCached(dir, f)) continue;
    const res = await fetchFile(f.url);
    if (!res.ok) throw new Error(`download falhou (HTTP ${res.status})`);
    const data = Buffer.from(await res.arrayBuffer());
    const hash = crypto.createHash('sha256').update(data).digest('hex');
    if (data.length !== f.size || hash !== f.sha256) throw new Error(`arquivo ${f.name} não confere (hash)`);
    await fs.promises.mkdir(dir, { recursive: true });
    const file = fileOf(dir, f);
    await fs.promises.writeFile(`${file}.part`, data);
    await fs.promises.rename(`${file}.part`, file); // inteiro ou nada: um arquivo pela metade nunca é usado
    onBytes(data.length);
  }
  return { data: fileOf(dir, ESPEAK_DATA), model: fileOf(dir, v.model) };
}
