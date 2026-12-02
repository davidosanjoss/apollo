import { describe, expect, it } from 'vitest';
import { isSameProxy, parseProxySettings, parseTrace, proxyConfig } from '../../src/main/proxy';

describe('parseProxySettings', () => {
  it('aceita servidor e porta válidos; normaliza espaços', () => {
    expect(parseProxySettings({ scheme: 'socks5', host: ' proxy.empresa.com ', port: 1080, bypass: ' *.empresa.com, 10.0.0.0/8 ', username: 'eu' }))
      .toEqual({ scheme: 'socks5', host: 'proxy.empresa.com', port: 1080, bypass: '*.empresa.com, 10.0.0.0/8', username: 'eu' });
    expect(parseProxySettings({ scheme: 'http', host: '[::1]', port: 3128 })).toMatchObject({ host: '[::1]', port: 3128 });
    expect(parseProxySettings({ scheme: 'direct', host: 'ignorado', port: 9 })).toEqual({ scheme: 'direct', host: '', port: 0, bypass: '', username: '' });
  });

  it('recusa o que não é válido (nada de texto livre indo parar nas regras do Chromium)', () => {
    for (const v of [null, {}, { scheme: 'ftp', host: 'a.com', port: 1 }, { scheme: 'http', host: '', port: 80 },
      { scheme: 'http', host: 'a.com', port: 0 }, { scheme: 'http', host: 'a.com', port: 70000 }, { scheme: 'http', host: 'a.com;socks5://x', port: 80 },
      { scheme: 'http', host: 'a.com', port: 80, bypass: 'x\ny' }, { scheme: 'http', host: 'a.com', port: 80, username: 'a\r\nb' }]) {
      expect(parseProxySettings(v), JSON.stringify(v)).toBeNull();
    }
  });
});

describe('proxyConfig', () => {
  it('sem configuração: proxy do sistema (como antes); direta; servidor fixo com exceções', () => {
    expect(proxyConfig(null)).toEqual({ mode: 'system' });
    expect(proxyConfig({ scheme: 'direct', host: '', port: 0, bypass: '', username: '' })).toEqual({ mode: 'direct' });
    expect(proxyConfig({ scheme: 'socks5', host: 'p.com', port: 1080, bypass: '*.a.com; 10.0.0.0/8', username: '' }))
      .toEqual({ mode: 'fixed_servers', proxyRules: 'socks5://p.com:1080', proxyBypassRules: '*.a.com,10.0.0.0/8' });
  });

  // Regressão: "<-loopback>" (que parecia proteger o computador) faz o contrário no Chromium:
  // manda localhost pelo proxy. Não pode aparecer nas regras.
  it('não tira a exceção implícita do próprio computador', () => {
    const c = proxyConfig({ scheme: 'http', host: 'p.com', port: 3128, bypass: '', username: '' });
    expect(c.proxyBypassRules).toBe('');
  });
});

describe('isSameProxy / parseTrace', () => {
  it('confere o proxy que pediu senha (host e porta)', () => {
    const p = { scheme: 'http' as const, host: 'Proxy.Empresa.com', port: 3128, bypass: '', username: 'u' };
    expect(isSameProxy(p, 'proxy.empresa.com', 3128)).toBe(true);
    expect(isSameProxy(p, 'proxy.empresa.com', 8080)).toBe(false);
    expect(isSameProxy(p, 'outro.com', 3128)).toBe(false);
    expect(isSameProxy({ ...p, host: '[::1]' }, '::1', 3128)).toBe(true);
    expect(isSameProxy(null, 'a', 1)).toBe(false);
  });

  it('lê IP e país da resposta da Cloudflare; ignora lixo', () => {
    expect(parseTrace('fl=1\nip=203.0.113.5\nts=1\nloc=BR\n')).toEqual({ ip: '203.0.113.5', country: 'BR' });
    expect(parseTrace('ip=<script>\nloc=brasil')).toEqual({ ip: null, country: null });
  });
});
