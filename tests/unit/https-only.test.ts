import { describe, expect, it } from 'vitest';
import { HttpsUpgrades, httpsOnlyModule, httpsUpgrade, httpsWarningUrl } from '../../src/main/privacy/https-only';
import { DEFAULT_TOGGLES } from '../../src/main/privacy/rules';

describe('httpsUpgrade', () => {
  it('troca http por https em domínios públicos', () => {
    expect(httpsUpgrade('http://exemplo.com.br/a?b=1#c')).toBe('https://exemplo.com.br/a?b=1#c');
    expect(httpsUpgrade('http://www.ufmg.br/')).toBe('https://www.ufmg.br/');
    expect(httpsUpgrade('http://meusite.github.io/')).toBe('https://meusite.github.io/'); // sufixo privado conhecido
  });

  it('não mexe em rede local, IPs, nomes sem ponto, domínios não públicos e portas fora do padrão', () => {
    for (const u of ['http://localhost:3000/', 'http://app.localhost/', 'http://192.168.0.1/', 'http://[::1]/', 'http://roteador/',
      'http://impressora.local/', 'http://nas.lan/', 'http://intranet.corp/', 'http://exemplo.com:8080/', 'https://exemplo.com/',
      'ftp://exemplo.com/', 'não é url']) {
      expect(httpsUpgrade(u), u).toBeNull();
    }
    expect(httpsUpgrade('http://exemplo.com:8080/', true)).toBe('https://exemplo.com:8080/');
  });
});

describe('HttpsUpgrades', () => {
  it('site sem HTTPS: falha na versão segura → aviso; "continuar" libera só naquela aba', () => {
    const u = new HttpsUpgrades();
    expect(u.decide('a', 'http://velho.com.br/x')).toBe('https://velho.com.br/x');
    const warning = u.failed('a', 'https://velho.com.br/x', -107);
    expect(warning).toBe(httpsWarningUrl('http://velho.com.br/x'));
    u.navigated('a', warning!);
    expect(u.decide('a', 'http://velho.com.br/x')).toBeNull(); // clicou em continuar
    expect(u.decide('a', 'http://velho.com.br/outra')).toBeNull(); // mesmo endereço, mesma aba
    expect(u.decide('b', 'http://velho.com.br/x')).toBe('https://velho.com.br/x'); // outra aba, não
    u.forget('a');
    expect(u.decide('a', 'http://velho.com.br/x')).toBe('https://velho.com.br/x');
  });

  it('o aviso só libera o endereço dele, e só enquanto está aberto', () => {
    const u = new HttpsUpgrades();
    u.navigated('a', httpsWarningUrl('http://velho.com.br/'));
    expect(u.decide('a', 'http://outro.com.br/')).toBe('https://outro.com.br/');
    u.navigated('a', 'https://outro.com.br/');
    expect(u.decide('a', 'http://velho.com.br/')).toBe('https://velho.com.br/');
  });

  it('sem internet ou nome inexistente: página de erro comum, não o aviso', () => {
    const u = new HttpsUpgrades();
    u.decide('a', 'http://velho.com.br/');
    expect(u.failed('a', 'https://velho.com.br/', -105)).toBeNull();
    expect(u.failed('a', 'https://outro.com/', -107)).toBeNull(); // não foi o Apollo que trocou
  });

  it('site que manda de volta para http (laço): aviso em vez de ficar rodando', () => {
    let t = 0;
    const u = new HttpsUpgrades(() => t);
    expect(u.decide('a', 'http://volta.com/')).toBe('https://volta.com/');
    t = 500;
    expect(u.decide('a', 'http://volta.com/')).toBe('warn');
    t = 60_000;
    expect(u.decide('a', 'http://volta.com/')).toBe('https://volta.com/');
  });
});

describe('httpsOnlyModule', () => {
  const req = (url: string, resourceType = 'mainFrame', method = 'GET') => ({ url, resourceType, method }) as never;
  const ctx = { workspaceId: 'w', tabId: 'a', tabUrl: null };
  it('redireciona só a navegação principal, e respeita a regra do site', () => {
    const u = new HttpsUpgrades();
    const on = httpsOnlyModule(u.decide.bind(u), () => DEFAULT_TOGGLES, () => {});
    expect(on.onBeforeRequest!(req('http://a.com/'), ctx)).toEqual({ redirectURL: 'https://a.com/' });
    expect(on.onBeforeRequest!(req('http://b.com/img.png', 'image'), ctx)).toBeUndefined();
    expect(on.onBeforeRequest!(req('http://c.com/', 'mainFrame', 'POST'), ctx)).toBeUndefined();
    const off = httpsOnlyModule(u.decide.bind(u), () => ({ ...DEFAULT_TOGGLES, httpsOnly: false }), () => {});
    expect(off.onBeforeRequest!(req('http://d.com/'), ctx)).toBeUndefined();
  });

  it('laço: cancela e avisa o navegador para mostrar o aviso', () => {
    let t = 0;
    const u = new HttpsUpgrades(() => t);
    const warned: string[] = [];
    const m = httpsOnlyModule(u.decide.bind(u), () => DEFAULT_TOGGLES, (_c, url) => warned.push(url));
    m.onBeforeRequest!(req('http://volta.com/'), ctx);
    t = 100;
    expect(m.onBeforeRequest!(req('http://volta.com/'), ctx)).toEqual({ cancel: true });
    expect(warned).toEqual(['http://volta.com/']);
  });
});
