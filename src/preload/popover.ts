// Ponte do menu por cima da página: recebe os itens e avisa o clique. Nada de Node, nada de ipcRenderer cru.
import { contextBridge, ipcRenderer } from 'electron';
import type { PopoverItem } from '../shared/types';

interface Data { title: string; items: PopoverItem[]; dense?: boolean }

contextBridge.exposeInMainWorld('popover', {
  onItems: (cb: (data: Data) => void): void => { ipcRenderer.on('popover:items', (_e, d: Data) => cb(d)); },
  pick: (itemId: string, action: 'open' | 'toggle', newTab: boolean): void => ipcRenderer.send('popover:pick', { itemId, action, newTab }),
  close: (): void => ipcRenderer.send('popover:pick', null),
});
