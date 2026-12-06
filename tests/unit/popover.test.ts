import { describe, expect, it } from 'vitest';
import { popoverBounds, popoverHeight, POPOVER_WIDTH } from '../../src/main/popover';
import { videoAt, PIP_MIN_WIDTH } from '../../src/preload/pip-button';

const win = { width: 1440, height: 900 };

describe('menu por cima da página', () => {
  it('"⋯": termina no ponto pedido (abre para a esquerda e para cima)', () => {
    const b = popoverBounds({ x: 1380, y: 890, side: 'left', align: 'bottom' }, 10, true, win);
    expect(b).toEqual({ x: 1380 - POPOVER_WIDTH, y: 890 - popoverHeight(10, true), width: POPOVER_WIDTH, height: popoverHeight(10, true) });
  });

  it('pasta: abre à direita da barra lateral, sem sair da janela', () => {
    const b = popoverBounds({ x: 228, y: 850, side: 'right', align: 'top' }, 5, true, win);
    expect(b.x).toBe(228);
    expect(b.y + b.height).toBeLessThanOrEqual(win.height);
    const tiny = popoverBounds({ x: 0, y: 0, side: 'right', align: 'top' }, 40, true, { width: 200, height: 300 });
    expect(tiny).toEqual({ x: 0, y: 0, width: 200, height: 300 });
  });
});

describe('botão do vídeo flutuante em cima do vídeo', () => {
  const v = (left: number, top: number, width: number, height: number, readyState = 4) => ({
    readyState, getBoundingClientRect: () => ({ left, top, width, height, right: left + width, bottom: top + height }) as DOMRect });

  it('acha o vídeo sob o mouse', () => {
    const big = v(100, 100, 640, 360);
    expect(videoAt([big], 300, 200)?.video).toBe(big);
    expect(videoAt([big], 50, 50)).toBeNull();
  });

  it('ignora miniaturas e vídeos sem imagem', () => {
    expect(videoAt([v(0, 0, PIP_MIN_WIDTH - 1, 200)], 10, 10)).toBeNull();
    expect(videoAt([v(0, 0, 640, 360, 0)], 10, 10)).toBeNull();
  });
});
