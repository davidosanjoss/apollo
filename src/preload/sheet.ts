// Ponte das folhas por cima da página (chave do Bitwarden, monitor de memória): recebe o modelo,
// devolve a key clicada e a altura do conteúdo. Nada de Node, nada de ipcRenderer cru.
import { contextBridge, ipcRenderer } from 'electron';
import type { SheetModel } from '../shared/types';

contextBridge.exposeInMainWorld('sheet', {
  onModel: (cb: (model: SheetModel | null) => void): void => { ipcRenderer.on('sheet:model', (_e, m: SheetModel | null) => cb(m)); },
  pick: (key: string): void => ipcRenderer.send('sheet:pick', key),
  size: (height: number): void => ipcRenderer.send('sheet:size', height),
  close: (): void => ipcRenderer.send('sheet:pick', null),
});
