import { describe, expect, it } from 'vitest';
import { canBoost, mainVideo } from '../../src/preload/video-controls';
import { gainLabel, rateLabel } from '../../src/shared/video';

describe('controles do vídeo', () => {
  it('rótulos em português', () => {
    expect(rateLabel(1.25)).toBe('1,25×');
    expect(rateLabel(2)).toBe('2×');
    expect(gainLabel(5)).toBe('500%');
    expect(gainLabel(1.5)).toBe('150%');
  });

  it('reforço de volume só onde o áudio não sairia mudo', () => {
    const page = 'https://www.youtube.com/watch?v=x';
    expect(canBoost('blob:https://www.youtube.com/abc', page, null)).toBe(true); // MSE
    expect(canBoost('https://www.youtube.com/v.mp4', page, null)).toBe(true); // mesma origem
    expect(canBoost('/v.mp4', page, null)).toBe(true);
    // Regressão: vídeo de outro site sem CORS ficaria mudo ao passar pelo Web Audio.
    expect(canBoost('https://cdn.outro.com/v.mp4', page, null)).toBe(false);
    expect(canBoost('https://cdn.outro.com/v.mp4', page, 'anonymous')).toBe(true);
    expect(canBoost('', page, null)).toBe(false);
    expect(canBoost('', page, null, true)).toBe(true); // srcObject (chamada, câmera)
  });

  it('a paleta controla o vídeo que está tocando, senão o maior', () => {
    const v = (id: string, paused: boolean, w: number) => ({ id, paused, getBoundingClientRect: () => ({ width: w, height: w }) });
    expect(mainVideo([v('a', true, 800), v('b', false, 200)])?.id).toBe('b');
    expect(mainVideo([v('a', true, 300), v('b', true, 800)])?.id).toBe('b');
    expect(mainVideo([])).toBeNull();
  });
});
