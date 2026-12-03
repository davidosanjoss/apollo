import { describe, expect, it } from 'vitest';
import { MAX_CHUNK, MAX_TEXT, splitSentences } from '../../src/main/tts/sentences';

describe('splitSentences (trechos da leitura em voz alta)', () => {
  it('quebra nas frases e nos parágrafos', () => {
    expect(splitSentences('Primeira frase. Segunda frase! Terceira?\n\nOutro parágrafo')).toEqual([
      'Primeira frase.', 'Segunda frase!', 'Terceira?', 'Outro parágrafo',
    ]);
  });

  it('abreviações e números não terminam a frase', () => {
    expect(splitSentences('O Dr. Silva e a Sra. Souza chegaram. Custou 3.5 mil.')).toEqual([
      'O Dr. Silva e a Sra. Souza chegaram.', 'Custou 3.5 mil.',
    ]);
  });

  it('frase depois de aspas e de reticências', () => {
    expect(splitSentences('Ele disse: "Vamos!" E foi… Depois voltou.')).toEqual(['Ele disse: "Vamos!"', 'E foi…', 'Depois voltou.']);
  });

  it('itens de lista em linhas separadas viram trechos separados', () => {
    expect(splitSentences('Compras:\n- pão\n- leite')).toEqual(['Compras:', '- pão', '- leite']);
  });

  it('frase longa demais é cortada nas vírgulas (nenhum trecho passa do limite)', () => {
    const long = Array.from({ length: 40 }, (_, i) => `parte número ${i} da frase`).join(', ');
    const parts = splitSentences(long);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((p) => p.length <= MAX_CHUNK)).toBe(true);
    expect(parts.join(' ').replace(/\s+/g, ' ')).toBe(long);
    // Sem espaço nenhum (ex.: um endereço enorme): corta assim mesmo.
    expect(splitSentences('x'.repeat(MAX_CHUNK * 2 + 5)).map((p) => p.length)).toEqual([MAX_CHUNK, MAX_CHUNK, 5]);
  });

  it('ignora trechos sem letra nem número e textos vazios', () => {
    expect(splitSentences('— * —\n\n   \n\nTexto.')).toEqual(['Texto.']);
    expect(splitSentences('')).toEqual([]);
  });

  it('texto enorme: lê só até o limite', () => {
    const parts = splitSentences('Frase curta aqui. '.repeat(MAX_TEXT / 10));
    expect(parts.join(' ').length).toBeLessThanOrEqual(MAX_TEXT);
  });
});
