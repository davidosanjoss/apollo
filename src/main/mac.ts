// macOS: janela com os botões nativos (semáforo) sobre a barra lateral, menu do app e
// links abertos por outros apps (no Mac eles chegam pelo evento "open-url", não pelo argv).
import type { BrowserWindowConstructorOptions, MenuItemConstructorOptions } from 'electron';

/**
 * Moldura da janela. No Mac fica a barra de título escondida com o semáforo nativo dentro da
 * área de arrastar da barra lateral (52px de altura); nos outros, sem moldura nenhuma (as
 * bolinhas são da própria interface).
 */
export function windowFrame(platform: NodeJS.Platform): BrowserWindowConstructorOptions {
  if (platform === 'darwin') return { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 18, y: 19 } };
  return { frame: false };
}

/**
 * Menu do app no Mac. Precisa existir: sem ele, Cmd+C/Cmd+V não funcionam nos campos. O menu
 * padrão do Electron não serve: o Cmd+W dele fecha a janela inteira e o Cmd+R recarrega a
 * interface (os atalhos de aba são do próprio Apollo, em shortcuts.ts).
 */
export function macMenuTemplate(appName: string): MenuItemConstructorOptions[] {
  return [
    {
      label: appName,
      submenu: [
        { role: 'about', label: `Sobre o ${appName}` },
        { type: 'separator' },
        { role: 'hide', label: `Ocultar o ${appName}` },
        { role: 'hideOthers', label: 'Ocultar os outros' },
        { role: 'unhide', label: 'Mostrar tudo' },
        { type: 'separator' },
        { role: 'quit', label: `Encerrar o ${appName}` },
      ],
    },
    {
      label: 'Editar',
      submenu: [
        { role: 'undo', label: 'Desfazer' },
        { role: 'redo', label: 'Refazer' },
        { type: 'separator' },
        { role: 'cut', label: 'Recortar' },
        { role: 'copy', label: 'Copiar' },
        { role: 'paste', label: 'Colar' },
        { role: 'pasteAndMatchStyle', label: 'Colar sem formatação' },
        { role: 'selectAll', label: 'Selecionar tudo' },
      ],
    },
    {
      label: 'Janela',
      submenu: [
        { role: 'minimize', label: 'Minimizar' },
        { role: 'zoom', label: 'Zoom' },
        { role: 'togglefullscreen', label: 'Tela cheia' },
      ],
    },
  ];
}

/**
 * Links que outros apps mandam abrir. Os que chegam antes de a janela existir (o Mac abre o
 * Apollo já com o link) ficam guardados e são entregues quando ela fica pronta.
 */
export class OpenUrlQueue {
  private pending: string[] = [];
  private target: ((url: string) => void) | null = null;

  push(url: string): void {
    if (!/^https?:\/\//i.test(url)) return; // só endereços web
    if (this.target) this.target(url);
    else this.pending.push(url);
  }

  attach(target: (url: string) => void): void {
    this.target = target;
    for (const url of this.pending.splice(0)) target(url);
  }
}
