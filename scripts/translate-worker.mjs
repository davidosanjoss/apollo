// O worker do Bergamot monta o endereço do .wasm com `file://${__filename}` e lê com
// url.pathname. No Windows isso vira "/C:/..." e o Node abre "C:\C:\..." (ENOENT): a tradução
// não funcionava. Aqui as duas linhas passam a usar pathToFileURL/fileURLToPath.
const FIXES = [
  ['new URL(`file://${__filename}`)', "require('node:url').pathToFileURL(__filename)"],
  ['readFile(url.pathname)', "readFile(require('node:url').fileURLToPath(url))"],
];

/** Código do translator-worker.js → corrigido. Lança se o pacote mudou (para o build não passar quieto). */
export function patchTranslatorWorker(src) {
  let out = src;
  for (const [from, to] of FIXES) {
    if (out.split(from).length !== 2) throw new Error(`translator-worker.js mudou: não achei ${from}`);
    out = out.replace(from, () => to);
  }
  return out;
}
