import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SafeBrowsing, dangerWarningUrl, hostAndParents, matches, parseThreatList, refreshThreatLists } from '../../src/main/privacy/safe-browsing';

const LIST = `! Title: Phishing URL Blocklist
! Updated: 2026-12-09
golpe-banco.com
||login-falso.net^
||docs.google.com/presentation/d/e/ABC/pub?start=false&amp;loop=false^$all
||github.com/fulano/virus/releases/download/^$all
@@||exemplo.com^
example.com##.banner
not a host
`;

describe('listas de sites perigosos', () => {
  const list = parseThreatList(LIST);

  it('lê domínios inteiros e começos de endereço; ignora comentários, exceções e cosméticos', () => {
    expect([...list.hosts].sort()).toEqual(['golpe-banco.com', 'login-falso.net']);
    expect(list.urls.get('docs.google.com')).toEqual(['/presentation/d/e/ABC/pub?start=false&loop=false']);
    expect(list.urls.get('github.com')).toEqual(['/fulano/virus/releases/download/']);
  });

  it('subdomínios do domínio da lista também valem', () => {
    expect(hostAndParents('a.b.golpe-banco.com')).toEqual(['a.b.golpe-banco.com', 'b.golpe-banco.com', 'golpe-banco.com']);
    expect(matches(list, 'https://www.golpe-banco.com/entrar')).toBe(true);
    expect(matches(list, 'http://login-falso.net/')).toBe(true);
    expect(matches(list, 'https://golpe-banco.com.br/')).toBe(false);
    expect(matches(list, 'https://naogolpe-banco.com/')).toBe(false);
  });

  it('endereço específico: só aquele caminho, não o site inteiro', () => {
    expect(matches(list, 'https://github.com/fulano/virus/releases/download/x.zip')).toBe(true);
    expect(matches(list, 'https://github.com/fulano/outro')).toBe(false);
    expect(matches(list, 'https://docs.google.com/presentation/d/e/ABC/pub?start=false&loop=false')).toBe(true);
    expect(matches(list, 'https://docs.google.com/document/d/xyz')).toBe(false);
  });

  it('a porta da lista não conta', () => {
    expect(matches(parseThreatList('||golpe.com:8080/x^'), 'https://golpe.com/x/y')).toBe(true);
  });

  it('só http(s)', () => {
    expect(matches(list, 'apollo://home')).toBe(false);
    expect(matches(list, 'lixo')).toBe(false);
  });

  it('aviso por aba: "continuar" só vale com o aviso aberto, e libera o site só naquela aba', () => {
    const sb = new SafeBrowsing();
    sb.setLists({ phishing: list });
    const url = 'https://golpe-banco.com/entrar';
    expect(sb.decide('t1', url)).toBe('phishing');
    const warning = dangerWarningUrl(url, 'phishing');
    sb.navigated('t1', warning);
    // Regressão: voltar no histórico até a navegação cancelada (sem clicar em "continuar") abria o site.
    expect(sb.decide('t1', url)).toBe('phishing');
    sb.continueFrom('t1', 'https://outro.com/', url); // só a página de aviso pode pedir
    expect(sb.decide('t1', url)).toBe('phishing');
    sb.continueFrom('t1', warning, url);
    expect(sb.decide('t1', url)).toBeNull(); // clicou em "continuar"
    expect(sb.decide('t1', 'https://golpe-banco.com/outra')).toBeNull(); // liberado nesta aba
    expect(sb.decide('t2', url)).toBe('phishing'); // outra aba continua avisando
    // Regressão de segurança: sem o aviso aberto, um link da página não pula o aviso.
    sb.navigated('t2', 'https://outro.com/');
    expect(sb.decide('t2', url)).toBe('phishing');
    sb.forget('t1');
    expect(sb.decide('t1', url)).toBe('phishing');
  });

  it('phishing tem preferência no aviso; malware também é detectado', () => {
    const sb = new SafeBrowsing();
    sb.setLists({ phishing: parseThreatList('a.com\n'), malware: parseThreatList('a.com\nb.com\n') });
    expect(sb.threatOf('https://a.com/')).toBe('phishing');
    expect(sb.threatOf('https://b.com/')).toBe('malware');
    expect(sb.threatOf('https://c.com/')).toBeNull();
  });

  it('atualização: grava a lista nova; resposta vazia ou com erro mantém a anterior', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apollo-sb-'));
    const big = Array.from({ length: 20 }, (_, i) => `site${i}.com`).join('\n');
    const ok = (async () => new Response(big)) as unknown as typeof fetch;
    const lists = await refreshThreatLists(dir, ok);
    expect(lists.phishing?.hosts.has('site3.com')).toBe(true);
    fs.utimesSync(path.join(dir, 'safe-browsing', 'phishing.txt'), new Date(0), new Date(0)); // vencida
    const empty = (async () => new Response('')) as unknown as typeof fetch;
    const again = await refreshThreatLists(dir, empty);
    expect(again.phishing).toBeUndefined();
    expect(fs.readFileSync(path.join(dir, 'safe-browsing', 'phishing.txt'), 'utf8')).toBe(big);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
