// "Ler depois" offline: guarda cada página da lista como MHTML (um arquivo só, com imagens e
// estilos) em <userData>/reading-offline/<id>.mhtml. Sem internet, a aba abre a cópia.
import { WebContentsView, type Session, type WebContents } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** Erros de rede em que vale mostrar a cópia (o site não respondeu; não é 404 nem bloqueio). */
export const OFFLINE_ERRORS = new Set([
  -7 /* TIMED_OUT */, -21 /* NETWORK_CHANGED */, -100 /* CONNECTION_CLOSED */, -101 /* CONNECTION_RESET */,
  -102 /* CONNECTION_REFUSED */, -104 /* CONNECTION_FAILED */, -105 /* NAME_NOT_RESOLVED */,
  -106 /* INTERNET_DISCONNECTED */, -109 /* ADDRESS_UNREACHABLE */, -118 /* CONNECTION_TIMED_OUT */,
  -130 /* PROXY_CONNECTION_FAILED */, -137 /* NAME_RESOLUTION_FAILED */, -324 /* EMPTY_RESPONSE */,
]);

/** Quanto esperar por uma página que nem está aberta (link do botão direito). */
const LOAD_TIMEOUT_MS = 30_000;
/** Depois de carregar: um tempo para imagens e conteúdo que chega por script. */
const SETTLE_MS = 1_500;

export class OfflineCopies {
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly dir: string) {}

  fileOf(id: string): string {
    return path.join(this.dir, `${id.replace(/[^\w-]/g, '')}.mhtml`);
  }

  urlOf(id: string): string {
    return pathToFileURL(this.fileOf(id)).href;
  }

  /** A URL é de uma cópia offline (para a aba continuar mostrando o endereço original). */
  isCopyUrl(url: string): boolean {
    return url.startsWith(pathToFileURL(this.dir).href + '/');
  }

  has(id: string): boolean {
    return fs.existsSync(this.fileOf(id));
  }

  /** Salva a página já aberta (o que a pessoa está vendo). Devolve o tamanho, ou null. */
  saveFromPage(id: string, wc: WebContents): Promise<number | null> {
    return this.enqueue(() => this.write(id, wc));
  }

  /** Carrega o endereço numa vista escondida (com a sessão do workspace) e salva. */
  saveFromUrl(id: string, url: string, ses: Session): Promise<number | null> {
    return this.enqueue(async () => {
      const view = new WebContentsView({ webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false } });
      const wc = view.webContents;
      wc.setAudioMuted(true);
      wc.setWindowOpenHandler(() => ({ action: 'deny' }));
      try {
        const loaded = await Promise.race([
          wc.loadURL(url).then(() => true, () => false),
          new Promise<boolean>((r) => setTimeout(() => r(false), LOAD_TIMEOUT_MS)),
        ]);
        if (!loaded || wc.isDestroyed()) return null;
        await new Promise((r) => setTimeout(r, SETTLE_MS));
        return await this.write(id, wc);
      } finally {
        if (!wc.isDestroyed()) wc.close();
      }
    });
  }

  remove(id: string): void {
    fs.rmSync(this.fileOf(id), { force: true });
  }

  removeAll(): void {
    fs.rmSync(this.dir, { recursive: true, force: true });
  }

  /** Apaga arquivos sem item na lista (ex.: workspace excluído). */
  prune(keep: Set<string>): void {
    let names: string[] = [];
    try { names = fs.readdirSync(this.dir); } catch { return; }
    for (const n of names) {
      const id = n.replace(/\.mhtml$/, '');
      if (!keep.has(id)) fs.rmSync(path.join(this.dir, n), { force: true });
    }
  }

  private async write(id: string, wc: WebContents): Promise<number | null> {
    if (wc.isDestroyed()) return null;
    const file = this.fileOf(id);
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      await wc.savePage(file, 'MHTML');
      return fs.statSync(file).size;
    } catch {
      fs.rmSync(file, { force: true });
      return null;
    }
  }

  /** Uma de cada vez: salvar várias páginas juntas pesaria à toa. */
  private enqueue<T>(job: () => Promise<T>): Promise<T> {
    const run = this.queue.then(job);
    this.queue = run.then(() => undefined, () => undefined);
    return run;
  }
}
