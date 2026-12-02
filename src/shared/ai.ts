// Contrato do painel de IA (página apollo://ai ↔ processo principal).
// A chave de API nunca sai do processo principal: a página só vê se ela existe.

export type AiProvider = 'anthropic' | 'openai' | 'gemini';

export const AI_PROVIDERS: { id: AiProvider; name: string; keyHint: string; keyUrl: string }[] = [
  { id: 'anthropic', name: 'Claude (Anthropic)', keyHint: 'sk-ant-…', keyUrl: 'https://platform.claude.com/settings/keys' },
  { id: 'openai', name: 'ChatGPT (OpenAI)', keyHint: 'sk-…', keyUrl: 'https://platform.openai.com/api-keys' },
  { id: 'gemini', name: 'Gemini (Google)', keyHint: 'AIza…', keyUrl: 'https://aistudio.google.com/apikey' },
];

export const aiProviderName = (p: AiProvider): string => AI_PROVIDERS.find((x) => x.id === p)?.name ?? p;

/** Anexo de uma mensagem: texto da página, trecho selecionado ou imagem (captura). */
export type AiAttachment =
  | { kind: 'page'; title: string; url: string; text: string }
  | { kind: 'selection'; url: string; text: string }
  | { kind: 'image'; label: string; mime: 'image/png' | 'image/jpeg'; base64: string };

export interface AiMessage {
  role: 'user' | 'assistant';
  text: string;
  attachments?: AiAttachment[];
}

/** O que a página do painel mostra (sem as imagens: só rótulo e miniatura). */
export interface AiAttachmentView { kind: AiAttachment['kind']; label: string; thumb?: string }

export interface AiModelOption { provider: AiProvider; id: string; label: string }

export interface AiViewState {
  /** Provedores com chave salva. Vazio = painel mostra "configure uma chave". */
  configured: AiProvider[];
  models: AiModelOption[];
  /** Modelo escolhido ("provedor:id"), ou null. */
  model: string | null;
  messages: { role: 'user' | 'assistant'; text: string; attachments: AiAttachmentView[]; error?: boolean }[];
  /** Anexos esperando a próxima mensagem. */
  pending: AiAttachmentView[];
  streaming: boolean;
  /** Aba ativa é uma página da web (dá para anexar a página). */
  pageAvailable: boolean;
}

export type AiPageCommand =
  | { type: 'send'; text: string }
  | { type: 'stop' }
  | { type: 'new-chat' }
  | { type: 'model'; model: string }
  | { type: 'attach-page' }
  | { type: 'capture' }
  | { type: 'remove-attachment'; index: number }
  | { type: 'settings' }
  | { type: 'open-link'; url: string }
  | { type: 'copy'; text: string };

export function validAiPageCommand(c: unknown): c is AiPageCommand {
  if (!c || typeof c !== 'object') return false;
  const o = c as Record<string, unknown>;
  switch (o.type) {
    case 'send': return typeof o.text === 'string' && o.text.length <= 100_000;
    case 'stop': case 'new-chat': case 'attach-page': case 'capture': case 'settings': return true;
    case 'model': return typeof o.model === 'string' && o.model.length <= 200;
    case 'remove-attachment': return Number.isInteger(o.index) && (o.index as number) >= 0;
    case 'open-link': return typeof o.url === 'string' && /^https?:\/\//i.test(o.url) && o.url.length <= 4096;
    case 'copy': return typeof o.text === 'string' && o.text.length <= 1_000_000;
    default: return false;
  }
}
