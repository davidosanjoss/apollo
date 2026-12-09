// Velocidade e volume do vídeo: opções comuns aos controles sobre o vídeo, à paleta e ao IPC.

export const VIDEO_RATES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 3] as const;
/** Volume em relação ao normal (1 = 100%). Acima de 1 passa por um compressor para não estourar. */
export const VIDEO_GAINS = [1, 1.5, 2, 3, 5] as const;

export const rateLabel = (r: number) => `${String(r).replace('.', ',')}×`;
export const gainLabel = (g: number) => `${Math.round(g * 100)}%`;
