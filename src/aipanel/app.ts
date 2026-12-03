// Página do painel de IA (apollo://ai). Sem privilégios: só a ponte `window.ai`.
import { aiProviderName, type AiAttachmentView, type AiPageCommand, type AiViewState } from '../shared/ai';
import { renderMarkdown } from './markdown';

declare global {
  interface Window {
    ai: {
      send(cmd: AiPageCommand): void;
      onState(cb: (s: AiViewState) => void): void;
      onFocus(cb: () => void): void;
    };
  }
}

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;
const send = (cmd: AiPageCommand) => window.ai.send(cmd);

const input = $<HTMLTextAreaElement>('#input');
const messagesEl = $('#messages');
const modelSel = $<HTMLSelectElement>('#model');
let state: AiViewState | null = null;

function chip(a: AiAttachmentView, onRemove?: () => void): HTMLElement {
  const c = document.createElement('span');
  c.className = 'chip';
  if (a.thumb) { const img = document.createElement('img'); img.src = a.thumb; img.alt = ''; c.append(img); }
  const label = document.createElement('span');
  label.textContent = a.label;
  c.title = a.label;
  c.append(label);
  if (onRemove) {
    const x = document.createElement('button');
    x.type = 'button';
    x.textContent = '×';
    x.title = 'Tirar';
    x.onclick = onRemove;
    c.append(x);
  }
  return c;
}

function copyButton(label: string, text: () => string): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = label;
  b.onclick = () => {
    send({ type: 'copy', text: text() });
    b.textContent = 'Copiado';
    setTimeout(() => { b.textContent = label; }, 1200);
  };
  return b;
}

function renderMessage(m: AiViewState['messages'][number], last: boolean): HTMLElement {
  const box = document.createElement('div');
  box.className = `msg ${m.role}${m.error ? ' error' : ''}`;
  if (m.attachments.length) {
    const chips = document.createElement('div');
    chips.className = 'chips';
    chips.append(...m.attachments.map((a) => chip(a)));
    box.append(chips);
  }
  const body = document.createElement('div');
  body.className = 'body';
  if (m.role === 'user') body.textContent = m.text;
  else {
    body.append(renderMarkdown(m.text));
    for (const pre of body.querySelectorAll('pre')) {
      const code = pre.querySelector('code');
      const b = copyButton('Copiar', () => code?.textContent ?? '');
      b.className = 'copy';
      pre.append(b);
    }
    if (last && state?.streaming) body.classList.add('typing');
  }
  box.append(body);
  if (m.role === 'assistant' && m.text && !(last && state?.streaming)) {
    const tools = document.createElement('div');
    tools.className = 'tools';
    tools.append(copyButton('Copiar resposta', () => m.text));
    box.append(tools);
  }
  return box;
}

function render(s: AiViewState): void {
  const atBottom = messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight < 40;
  state = s;

  // Modelos, agrupados por provedor.
  const key = JSON.stringify([s.models.map((m) => `${m.provider}:${m.id}`), s.model]);
  if (modelSel.dataset.key !== key) {
    modelSel.dataset.key = key;
    modelSel.replaceChildren();
    for (const p of s.configured) {
      const group = document.createElement('optgroup');
      group.label = aiProviderName(p);
      for (const m of s.models.filter((x) => x.provider === p)) {
        const o = document.createElement('option');
        o.value = `${m.provider}:${m.id}`;
        o.textContent = m.label;
        group.append(o);
      }
      if (group.childElementCount) modelSel.append(group);
    }
    modelSel.value = s.model ?? '';
  }
  modelSel.disabled = !s.models.length || s.streaming;

  const empty = !s.messages.length;
  $('#empty').hidden = !empty;
  messagesEl.hidden = empty;
  $('#empty-settings').hidden = s.configured.length > 0;
  $('#empty-text').textContent = !s.configured.length
    ? 'Conecte uma chave de API do Claude, do ChatGPT ou do Gemini para conversar aqui. A chave fica cifrada no seu computador.'
    : !s.models.length
      ? 'Buscando os modelos da sua conta…'
      : 'Pergunte qualquer coisa. O botão de página inclui o texto da aba atual; o da câmera, uma captura.';

  messagesEl.replaceChildren(...s.messages.map((m, i) => renderMessage(m, i === s.messages.length - 1)));
  if (atBottom || s.streaming) messagesEl.scrollTop = messagesEl.scrollHeight;

  $('#pending').replaceChildren(...s.pending.map((a, i) => chip(a, () => send({ type: 'remove-attachment', index: i }))));
  const canSend = Boolean(s.model) && !s.streaming;
  $<HTMLButtonElement>('#send').hidden = s.streaming;
  $<HTMLButtonElement>('#send').disabled = !canSend;
  $<HTMLButtonElement>('#stop').hidden = !s.streaming;
  $<HTMLButtonElement>('#attach-page').disabled = !s.pageAvailable;
  $<HTMLButtonElement>('#capture').disabled = !s.pageAvailable;
  $<HTMLButtonElement>('#new-chat').disabled = empty && !s.pending.length;
}

function autosize(): void {
  input.style.height = 'auto';
  input.style.height = `${Math.min(input.scrollHeight, 200)}px`;
}

function submit(): void {
  if (!state?.model || state.streaming) return;
  const text = input.value;
  if (!text.trim() && !state.pending.length) return;
  send({ type: 'send', text });
  input.value = '';
  autosize();
}

$('#composer').addEventListener('submit', (e) => { e.preventDefault(); submit(); });
input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); }
});
input.addEventListener('input', autosize);
$('#stop').onclick = () => send({ type: 'stop' });
$('#new-chat').onclick = () => send({ type: 'new-chat' });
$('#settings').onclick = () => send({ type: 'settings' });
$('#empty-settings').onclick = () => send({ type: 'settings' });
$('#attach-page').onclick = () => send({ type: 'attach-page' });
$('#capture').onclick = () => send({ type: 'capture' });
modelSel.onchange = () => send({ type: 'model', model: modelSel.value });

// Links das respostas abrem numa aba nova (nunca dentro do painel).
document.addEventListener('click', (e) => {
  const a = (e.target as Element).closest?.('a');
  if (!a) return;
  e.preventDefault();
  if (/^https?:/i.test(a.href)) send({ type: 'open-link', url: a.href });
});

window.ai.onState(render);
window.ai.onFocus(() => input.focus());
