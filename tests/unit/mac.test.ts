// macOS: moldura da janela, menu do app, links de outros apps e ⌘ nas dicas de atalho.
import { describe, expect, it } from 'vitest';
import { macMenuTemplate, OpenUrlQueue, windowFrame } from '../../src/main/mac';
import { macKeys } from '../../src/renderer/mac-keys';

describe('windowFrame', () => {
  it('Mac: barra de título escondida com o semáforo nativo dentro da área de arrastar', () => {
    const f = windowFrame('darwin');
    expect(f.titleBarStyle).toBe('hiddenInset');
    expect(f.frame).toBeUndefined(); // frame: false esconderia o semáforo
    expect(f.trafficLightPosition!.y).toBeLessThan(52 - 12); // cabe nos 52px da área de arrastar
  });
  it('Linux e Windows: sem moldura (as bolinhas são da interface)', () => {
    expect(windowFrame('linux')).toEqual({ frame: false });
    expect(windowFrame('win32')).toEqual({ frame: false });
  });
});

describe('macMenuTemplate', () => {
  const roles = (t: ReturnType<typeof macMenuTemplate>) =>
    t.flatMap((m) => (m.submenu as { role?: string }[]).map((i) => i.role).filter(Boolean));
  it('tem Copiar/Colar (sem menu, Cmd+C/Cmd+V não funcionam nos campos)', () => {
    expect(roles(macMenuTemplate('Apollo'))).toEqual(expect.arrayContaining(['copy', 'paste', 'cut', 'selectAll', 'undo', 'quit']));
  });
  it('não tem Fechar janela nem Recarregar (Cmd+W e Cmd+R são da aba, no Apollo)', () => {
    const r = roles(macMenuTemplate('Apollo'));
    for (const role of ['close', 'reload', 'forceReload', 'toggleDevTools']) expect(r).not.toContain(role);
  });
  it('usa o nome do app', () => {
    expect(macMenuTemplate('Apollo')[0].label).toBe('Apollo');
  });
});

describe('OpenUrlQueue', () => {
  it('guarda os links que chegam antes da janela e entrega na ordem', () => {
    const q = new OpenUrlQueue();
    q.push('https://a.example/');
    q.push('http://b.example/');
    const got: string[] = [];
    q.attach((u) => got.push(u));
    expect(got).toEqual(['https://a.example/', 'http://b.example/']);
    q.push('https://c.example/');
    expect(got).toEqual(['https://a.example/', 'http://b.example/', 'https://c.example/']);
  });
  it('só aceita endereços web', () => {
    const q = new OpenUrlQueue();
    const got: string[] = [];
    q.attach((u) => got.push(u));
    for (const u of ['file:///etc/passwd', 'javascript:alert(1)', 'apollo://ui/index.html', 'mailto:x@y']) q.push(u);
    expect(got).toEqual([]);
  });
});

describe('macKeys', () => {
  it('troca os nomes das teclas pelos símbolos do Mac', () => {
    expect(macKeys('Nova aba (Ctrl+T)')).toBe('Nova aba (⌘T)');
    expect(macKeys('Reabrir (Ctrl+Shift+T)')).toBe('Reabrir (⌘⇧T)');
    expect(macKeys('Alt+Esquerda')).toBe('⌥Esquerda');
  });
  it('sem atalho, devolve igual; trocar de novo não muda nada', () => {
    expect(macKeys('Configurações')).toBe('Configurações');
    expect(macKeys(macKeys('Ctrl+K'))).toBe('⌘K');
  });
});
