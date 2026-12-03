// Ponte do painel de IA (apollo://ai): manda comandos e recebe o estado.
// Nada de Node, nada de ipcRenderer cru; a chave de API nunca passa por aqui.
import { contextBridge, ipcRenderer } from 'electron';
import type { AiPageCommand, AiViewState } from '../shared/ai';

contextBridge.exposeInMainWorld('ai', {
  send: (cmd: AiPageCommand): void => ipcRenderer.send('ai:command', cmd),
  onState: (cb: (s: AiViewState) => void): void => { ipcRenderer.on('ai:state', (_e, s: AiViewState) => cb(s)); },
  onFocus: (cb: () => void): void => { ipcRenderer.on('ai:focus', () => cb()); },
});
