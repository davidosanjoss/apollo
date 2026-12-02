// Modelos da tradução local (Bergamot, os mesmos do Firefox Translations da época): um por
// sentido ("enpt" = inglês → português). Sem modelo direto, passa pelo inglês (es → en → pt).
// Cada arquivo é baixado uma vez, conferido pelo SHA-256 da lista embutida no Apollo (o
// servidor não consegue trocar o modelo) e guardado no perfil.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import registry from './registry.json';

export const MODELS_BASE = 'https://storage.googleapis.com/bergamot-models-sandbox/0.3.3';

/** Nomes dos idiomas (na interface) que têm modelo, de/para o inglês. */
export const LANGUAGE_NAMES: Record<string, string> = {
  pt: 'português', en: 'inglês', es: 'espanhol', fr: 'francês', de: 'alemão', it: 'italiano', nl: 'holandês',
  pl: 'polonês', ru: 'russo', uk: 'ucraniano', cs: 'tcheco', bg: 'búlgaro', et: 'estoniano', fa: 'persa',
  is: 'islandês', nb: 'norueguês (bokmål)', nn: 'norueguês (nynorsk)',
};

interface FileInfo { name: string; size: number; expectedSha256Hash: string }
type Entry = { model: FileInfo; lex: FileInfo; vocab?: FileInfo; srcvocab?: FileInfo; trgvocab?: FileInfo };
const REGISTRY = registry as unknown as Record<string, Entry>;

export interface Pair { from: string; to: string }
export interface ModelBuffers { model: ArrayBuffer; shortlist: ArrayBuffer; vocabs: ArrayBuffer[] }

const key = (p: Pair) => `${p.from}${p.to}`;
const has = (p: Pair) => Object.hasOwn(REGISTRY, key(p));

/** Modelos necessários para traduzir de `from` para `to` (1 direto, 2 pelo inglês), ou null. */
export function route(from: string, to: string): Pair[] | null {
  if (from === to) return null;
  if (has({ from, to })) return [{ from, to }];
  if (from !== 'en' && to !== 'en' && has({ from, to: 'en' }) && has({ from: 'en', to })) return [{ from, to: 'en' }, { from: 'en', to }];
  return null;
}

/** Arquivos de um modelo (para baixar e conferir). */
function files(p: Pair): FileInfo[] {
  const e = REGISTRY[key(p)];
  return [e.model, e.lex, ...(e.vocab ? [e.vocab] : [e.srcvocab!, e.trgvocab!])];
}

/** Tamanho a baixar para a rota (bytes; 0 = já está tudo no computador). */
export function missingBytes(dir: string, pairs: Pair[]): number {
  return pairs.flatMap((p) => files(p).map((f) => ({ p, f })))
    .filter(({ p, f }) => !isCached(dir, p, f)).reduce((n, { f }) => n + f.size, 0);
}

const fileOf = (dir: string, p: Pair, f: FileInfo) => path.join(dir, key(p), f.name);
const isCached = (dir: string, p: Pair, f: FileInfo) => {
  try { return fs.statSync(fileOf(dir, p, f)).size === f.size; } catch { return false; }
};

export type Fetch = (url: string) => Promise<{ ok: boolean; status: number; arrayBuffer(): Promise<ArrayBuffer> }>;

/** Baixa (se faltar) e lê os arquivos do modelo. `onBytes` avisa o progresso do download. */
export async function loadModel(dir: string, p: Pair, fetchFile: Fetch, onBytes: (n: number) => void = () => {}): Promise<ModelBuffers> {
  const e = REGISTRY[key(p)];
  if (!e) throw new Error(`sem modelo ${key(p)}`);
  const read = async (f: FileInfo): Promise<ArrayBuffer> => {
    const file = fileOf(dir, p, f);
    if (isCached(dir, p, f)) {
      const b = await fs.promises.readFile(file);
      return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
    }
    const res = await fetchFile(`${MODELS_BASE}/${key(p)}/${f.name}`);
    if (!res.ok) throw new Error(`download falhou (HTTP ${res.status})`);
    const data = Buffer.from(await res.arrayBuffer());
    const hash = crypto.createHash('sha256').update(data).digest('hex');
    if (data.length !== f.size || hash !== f.expectedSha256Hash) throw new Error(`arquivo ${f.name} não confere (hash)`);
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.part`;
    await fs.promises.writeFile(tmp, data);
    await fs.promises.rename(tmp, file); // inteiro ou nada: um arquivo pela metade nunca é usado
    onBytes(data.length);
    return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
  };
  const vocabs = e.vocab ? [await read(e.vocab)] : [await read(e.srcvocab!), await read(e.trgvocab!)];
  return { model: await read(e.model), shortlist: await read(e.lex), vocabs };
}

/** Espaço ocupado pelos modelos baixados (bytes). */
export function cachedBytes(dir: string): number {
  let n = 0;
  for (const k of Object.keys(REGISTRY)) {
    const [from, to] = [k.slice(0, 2), k.slice(2, 4)];
    for (const f of files({ from, to })) if (isCached(dir, { from, to }, f)) n += f.size;
  }
  return n;
}
