// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { attach, type FromPage } from '../../src/android/vault-content';

function fakePort() {
  const sent: FromPage[] = [];
  let listener: (m: unknown) => void = () => {};
  return { sent, port: { postMessage: (m: unknown) => sent.push(m as FromPage), onMessage: { addListener: (fn: (m: unknown) => void) => { listener = fn; } } }, deliver: (m: unknown) => listener(m) };
}

describe('extensão de senhas do Android', () => {
  it('avisa do campo de senha, preenche o que o app manda e avisa o login enviado', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = `<form><input id="u" name="email" type="email"><input id="p" type="password"><button id="b">Entrar</button></form>`;
    const f = fakePort();
    attach(document, f.port);
    expect(f.sent).toContainEqual({ type: 'fields', password: true });

    f.deliver({ type: 'fill', username: 'ana@exemplo.com', password: 's3nha' });
    expect((document.querySelector('#u') as HTMLInputElement).value).toBe('ana@exemplo.com');
    expect(f.sent).toContainEqual({ type: 'filled', what: 'login', ok: true });

    (document.querySelector('#b') as HTMLButtonElement).click();
    expect(f.sent).toContainEqual({ type: 'login', username: 'ana@exemplo.com', password: 's3nha' });

    // Formulário que some (página de uma tela só): avisa que não há mais campo de senha.
    document.body.innerHTML = '<p>ok</p>';
    await vi.advanceTimersByTimeAsync(600);
    expect(f.sent.at(-1)).toEqual({ type: 'fields', password: false });
    vi.useRealTimers();
  });

  it('código de verificação e senha nova', () => {
    document.body.innerHTML = `<input id="c" autocomplete="one-time-code"><input id="n" type="password"><input id="n2" type="password">`;
    const f = fakePort();
    attach(document, f.port);
    f.deliver({ type: 'fillOtp', code: '123456' });
    expect((document.querySelector('#c') as HTMLInputElement).value).toBe('123456');
    f.deliver({ type: 'fillPassword', password: 'Nova-Senha-1' });
    expect((document.querySelector('#n2') as HTMLInputElement).value).toBe('Nova-Senha-1');
    expect(f.sent).toContainEqual({ type: 'filled', what: 'password', ok: true });
  });

  it('passkeys: leva o pedido do script da página ao app e devolve a resposta', () => {
    document.body.innerHTML = '';
    const f = fakePort();
    attach(document, f.port);
    const got: string[] = [];
    document.addEventListener('apollo-webauthn-response', (e) => got.push((e as CustomEvent).detail));
    document.dispatchEvent(new CustomEvent('apollo-webauthn-request', { detail: '{"id":1,"kind":"get"}' }));
    document.dispatchEvent(new CustomEvent('apollo-webauthn-request', { detail: { nao: 'texto' } })); // só texto passa
    document.dispatchEvent(new CustomEvent('apollo-webauthn-cancel', { detail: '{"id":1}' }));
    expect(f.sent.filter((m) => m.type.startsWith('webauthn'))).toEqual([
      { type: 'webauthn', request: '{"id":1,"kind":"get"}' }, { type: 'webauthnCancel', request: '{"id":1}' }]);
    f.deliver({ type: 'webauthnResponse', detail: '{"id":1,"ok":{}}' });
    expect(got).toEqual(['{"id":1,"ok":{}}']);
  });

  it('o arquivo gerado no app está em dia com o código', async () => {
    // @ts-expect-error script .mjs sem tipos
    const { bundle, bundlePage, OUT, OUT_PAGE } = await import('../../scripts/build-android-vault.mjs');
    // Regressão: no Windows o git entrega os arquivos com CRLF e o teste falhava sem diferença
    // real (o .gitattributes fixa LF; a comparação também ignora o fim de linha).
    const read = (f: string) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
    expect(read(OUT), 'rode: node scripts/build-android-vault.mjs').toBe(await bundle());
    expect(read(OUT_PAGE), 'rode: node scripts/build-android-vault.mjs').toBe(await bundlePage());
  });
});
