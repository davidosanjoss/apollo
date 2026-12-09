// Congelar abas paradas (como o Chrome faz com abas em segundo plano): a página continua na
// memória, mas o JavaScript dela para (timers, animações, conexões que acordam a página).
// Voltar para a aba é instantâneo, sem recarregar — diferente da hibernação, que tira a página
// da memória e recarrega ao voltar. Economiza processador e bateria, não memória.
// Puro e testável: o Browser coleta os fatos e aplica a decisão.

/** Minutos fora da tela até congelar. */
export const FREEZE_AFTER_MIN = 5;

export interface FreezeCandidate {
  id: string;
  /** Tem página carregada. */
  alive: boolean;
  /** Está à mostra (aba ativa, tela dividida ou mini janela). */
  visible: boolean;
  /** Marcada pelo usuário como "manter sempre ativa". */
  keepAwake: boolean;
  /** Tocando som, vídeo flutuante, câmera ou microfone em uso. */
  playingMedia: boolean;
  /**
   * O site pode mostrar notificações: chats e e-mail (WhatsApp, Slack, Gmail…) avisam de
   * mensagem nova pelo JavaScript da página, que congelada não roda.
   */
  notifies: boolean;
  frozen: boolean;
  /** Momento (ms) em que deixou de estar na tela pela última vez. */
  lastSeenAt: number;
}

export function canFreeze(t: FreezeCandidate): boolean {
  return t.alive && !t.frozen && !t.visible && !t.keepAwake && !t.playingMedia && !t.notifies;
}

export function pickTabsToFreeze(tabs: FreezeCandidate[], now: number, afterMin = FREEZE_AFTER_MIN, minuteMs = 60_000): string[] {
  return tabs.filter((t) => canFreeze(t) && now - t.lastSeenAt >= afterMin * minuteMs).map((t) => t.id);
}

/**
 * Congeladas que precisam voltar: ficaram à mostra ou começaram a tocar/notificar (ex.: o
 * usuário liberou as notificações do site em outra aba).
 */
export function pickTabsToThaw(tabs: FreezeCandidate[]): string[] {
  return tabs.filter((t) => t.frozen && (t.visible || t.keepAwake || t.playingMedia || t.notifies)).map((t) => t.id);
}
