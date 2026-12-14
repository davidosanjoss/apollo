// Infra dos testes de integração: servidor HTTP local + Apollo real controlado via CDP.
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import QRCode from 'qrcode';

const RESOURCES_URL = 'https://raw.githubusercontent.com/ghostery/adblocker/master/packages/adblocker/assets/ublock-origin/resources.json';
import type { UiCommand, UiState } from '../../src/shared/types';

const electronBin = createRequire(import.meta.url)('electron') as unknown as string;
const ROOT = path.resolve(import.meta.dirname, '../..');

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function waitFor<T>(fn: () => Promise<T> | T, what: string, timeout = 10_000): Promise<NonNullable<T>> {
  const end = Date.now() + timeout;
  let last: unknown;
  while (Date.now() < end) {
    try {
      const v = await fn();
      if (v) return v as NonNullable<T>;
    } catch (err) { last = err; }
    await sleep(100);
  }
  throw new Error(`timeout esperando: ${what}${last ? ` (${String(last)})` : ''}`);
}

// ------------------------------------------------------------ servidor de sites de teste

export interface TestSite {
  url: string;
  /** Mesmo servidor por outro nome (localhost ≠ 127.0.0.1: conta como OUTRO site). */
  thirdParty: string;
  /** Caminhos que chegaram ao servidor (para provar que algo foi bloqueado na rede). */
  hits: string[];
  /** Último cabeçalho Cookie recebido por caminho. */
  cookies: Map<string, string>;
  close: () => Promise<void>;
}

/** Sites falsos: /page?title=X, /headers (eco), /set-cookie?v=X, /cookie. */
export async function startSite(): Promise<TestSite> {
  const hits: string[] = [];
  const cookies = new Map<string, string>();
  let port = 0;
  const server = http.createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://x');
    hits.push(u.pathname);
    cookies.set(u.pathname, req.headers.cookie ?? '');
    const html = (body: string, title = 'Teste', headers: Record<string, string> = {}) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', ...headers });
      res.end(`<!doctype html><title>${title}</title><body>${body}</body>`);
    };
    switch (u.pathname) {
      case '/page': return html('ok', u.searchParams.get('title') ?? 'Teste');
      case '/preview-links': return html(`<p style="padding:40px"><a id="l" href="/page?title=Destino">Destino</a></p>`, 'Links');
      case '/hide-me': return html(`<div class="topo" style="height:60px">Topo</div>
        <div class="anuncio-chato" style="width:300px;height:120px;background:#fc0">Compre já</div><p id="texto">Texto</p>`, u.searchParams.get('title') ?? 'Esconder');
      // Toca um som contínuo (oscilador do Web Audio), para a aba "tocando som".
      case '/beep': return html(`<script>const c = new AudioContext(); const o = c.createOscillator(); const g = c.createGain(); g.gain.value = 0.05;
        o.connect(g).connect(c.destination); o.start(); window.__ctx = c;</script>`, u.searchParams.get('title') ?? 'Beep');
      case '/blocktest':
        // Página em 127.0.0.1 que carrega um "anúncio" e um "rastreador" de localhost (terceiros).
        return html(`<script src="http://localhost:${port}/ads/banner.js"></script>
          <img src="http://localhost:${port}/track/pixel.gif">`, u.searchParams.get('title') ?? 'Bloqueio');
      case '/signup':
        return html(`<form onsubmit="return false"><input id="email" type="email" name="email">
          <input id="nova" type="password" name="nova"><input id="conf" type="password" name="conf"></form>`, 'Cadastro');
      case '/step1':
        return html(`<form onsubmit="return false"><input id="email" type="email" name="loginfmt"><button id="avancar">Avançar</button></form>`, 'Etapa 1');
      case '/step2':
        return html(`<form onsubmit="return false"><input id="senha" type="password" name="passwd"><button id="entrar">Entrar</button></form>`, 'Etapa 2');
      case '/share':
        // Como o Teams/Meet: botão chama getDisplayMedia (precisa de clique do usuário).
        return html(`<button id="compartilhar" style="width:200px;height:60px">Compartilhar</button><script>
          window.resultado = 'nada';
          document.getElementById('compartilhar').onclick = async () => {
            try {
              const s = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
              window.resultado = 'ok:' + s.getTracks().map((t) => t.kind).sort().join('+');
              s.getTracks().forEach((t) => t.stop());
            } catch (e) { window.resultado = 'erro:' + e.name; }
          };</script>`, 'Reunião');
      case '/custom':
        // A página tem uma variável própria: a personalização (mundo isolado) não pode vê-la.
        return html(`<p id="alvo">texto</p><script>window.segredoDaPagina = 'só da página';</script>`, 'Custom');
      case '/links':
        return html(`<a id="novo" href="/page?title=Aberto+do+painel" target="_blank">abrir</a>
          <p id="ua"></p><script>document.getElementById('ua').textContent = navigator.userAgent;</script>`, 'Links');
      case '/checkout':
        // Loja: endereço de entrega e cartão (sem autocomplete, como muitos sites brasileiros).
        return html(`<form onsubmit="return false"><input id="nome" name="nome_completo"><input id="cpf" name="cpf">
          <input id="cep" name="cep"><input id="rua" name="endereco"><input id="bairro" name="bairro"><input id="cidade" name="cidade">
          <select id="uf" name="uf"><option value="">UF</option><option value="PE">Pernambuco</option><option value="SP">São Paulo</option></select>
          <label for="num">Número do cartão</label><input id="num"><input id="titular" name="titular">
          <input id="validade" name="validade" placeholder="MM/AA"><input id="cvv" name="cvv" placeholder="CVV"></form>`, 'Pagamento');
      case '/login':
        return html(`<form><input id="busca" type="search" name="q">
          <input id="email" type="email" name="email"><input id="senha" type="password" name="senha"></form>`, 'Entrar');
      case '/cosmetic':
        return html(`<div class="anuncio">ANUNCIO</div><div id="conteudo">conteudo</div>
          <script>document.title = window.adsEnabled === false ? 'scriptlet-ok' : 'scriptlet-nao';
          try { window.prunado = JSON.stringify(JSON.parse('{"anuncioA":1,"anuncioB":2,"video":3}')); } catch (e) { window.prunado = 'erro: ' + e.message; }
          setTimeout(() => { const d = document.createElement('div'); d.className = 'ad-slot-generico'; d.textContent = 'TARDIO';
            document.body.appendChild(d); }, 300);</script>`, 'cosmetic');
      case '/set-cookie-3p':
        // Cookie que PODE ir em requisições de terceiros (SameSite=None; localhost conta como seguro).
        res.writeHead(200, {
          'content-type': 'image/gif',
          'set-cookie': `tp=${u.searchParams.get('v')}; SameSite=None; Secure; Path=/; Max-Age=86400`,
        });
        return res.end(Buffer.from('R0lGODlhAQABAAAAACw=', 'base64'));
      case '/notify':
        // Como o WhatsApp: consulta a permissão, pede no clique e mostra notificações.
        return html(`<button id="pedir" style="width:200px;height:50px">Ativar notificações</button>
          <button id="simular" style="width:200px;height:50px">clique real</button><script>
          window.log = [];
          document.getElementById('pedir').onclick = async () => { window.log.push('pedido:' + await Notification.requestPermission()); };
          // Simula o clique na notificação: o Chromium dá ativação ao clicar nela; aqui, um clique real na página.
          document.getElementById('simular').onclick = () => document.dispatchEvent(new CustomEvent('apollo-notification-click'));
          </script>`, u.searchParams.get('title') ?? 'Mensagens');
      case '/fs':
        // Como o player do YouTube: botão põe um elemento em tela cheia.
        return html(`<div id="player" style="background:#000;color:#fff;height:200px">vídeo</div>
          <button id="cheia" style="width:200px;height:50px">Tela cheia</button><script>
          document.getElementById('cheia').onclick = () => document.getElementById('player').requestFullscreen();</script>`, 'Player');
      case '/article': {
        // Página de notícia: menu, anúncio, artigo longo e um script que tenta redesenhar a página.
        const p = (i: number) => `<p>Parágrafo ${i}. O cálculo diferencial estuda taxas de variação e inclinações de curvas, e é a base de boa parte da física e da engenharia. O cálculo diferencial estuda taxas de variação e inclinações de curvas, e é a base de boa parte da física e da engenharia. O cálculo diferencial estuda taxas de variação e inclinações de curvas, e é a base de boa parte da física e da engenharia.</p>`;
        return html(`<nav id="menu"><a href="/">Início</a> <a href="/x">Esportes</a></nav>
          <div class="ad" id="anuncio">COMPRE AGORA</div>
          <article><h1>Limites e derivadas</h1><p class="byline">Por Ana Souza</p>
          ${Array.from({ length: 12 }, (_, i) => p(i + 1)).join('')}
          <p><img src="/nao-existe.png" onerror="document.body.dataset.invadiu='1'" alt="figura"></p></article>
          <footer>Rodapé do site</footer>
          <script>setInterval(() => { document.body && document.body.insertAdjacentText('beforeend', 'INVADIU'); }, 300);</script>`, 'Notícia');
      }
      case '/sw.js':
        // Service worker de teste: mostra notificação quando a página pede; "clique falso" a pedido.
        res.writeHead(200, { 'content-type': 'text/javascript' });
        return res.end(`self.addEventListener('message', async (e) => {
          if (e.data === 'mostrar') await self.registration.showNotification('Nova mensagem', { body: 'Oi', tag: 'msg' });
          if (e.data === 'clique-falso') self.dispatchEvent(new Event('notificationclick'));
          e.source && e.source.postMessage('ok:' + e.data);
        });
        self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));`);
      case '/sw-page':
        return html(`<p>mensagens</p><script>
          window.respostas = [];
          navigator.serviceWorker.addEventListener('message', (e) => window.respostas.push(e.data));
          window.pronto = navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready).then(() => true);
          window.mandar = (m) => navigator.serviceWorker.ready.then((r) => r.active.postMessage(m));
          </script>`, u.searchParams.get('title') ?? 'Mensageiro');
      case '/camera':
        // Como uma chamada do WhatsApp/Teams: pede câmera e microfone.
        return html(`<button id="ligar" style="width:200px;height:60px">Ligar</button><script>
          window.resultado = 'nada';
          document.getElementById('ligar').onclick = async () => {
            try {
              const s = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
              window.resultado = 'ok:' + s.getTracks().map((t) => t.kind).sort().join('+');
              s.getTracks().forEach((t) => t.stop());
            } catch (e) { window.resultado = 'erro:' + e.name; }
          };</script>`, 'Chamada');
      case '/terminal':
        // Como um terminal web (xterm.js): usa Ctrl+R (busca no histórico) e não deixa o navegador agir.
        return html(`<pre id="saida" style="min-height:200px">$ </pre><script>
          window.log = [];
          document.addEventListener('keydown', (e) => {
            if (e.ctrlKey && e.key === 'r') { e.preventDefault(); window.log.push('busca-reversa'); }
          });</script>`, 'Terminal');
      case '/fake-ai': {
        // Site de assistente falso (painel de IA): campo de mensagem como o do Claude (editor rico),
        // um que só aparece depois de carregar (como os apps de página única), um <textarea>
        // comum, ou nenhum (não está logado). Anota colagens e se algo foi enviado (Enter).
        const kind = u.searchParams.get('kind') ?? 'pm';
        const field = kind === 'pm' ? `<div data-testid="chat-input" class="ProseMirror" contenteditable="true" style="min-height:40px;border:1px solid"></div>`
          : kind === 'ta' ? `<textarea style="width:300px;height:60px"></textarea>` : '';
        return html(`<p>Assistente ${kind}</p>${field}<script>
          window.boot = Math.random(); window.pastes = []; window.sent = 0;
          document.addEventListener('paste', (e) => window.pastes.push([...e.clipboardData.items].map((i) => i.type)), true);
          document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) window.sent++; }, true);
          window.composer = () => { const el = document.querySelector('[contenteditable], textarea'); return el ? (el.value ?? el.innerText) : null; };
          ${kind === 'late' ? `setTimeout(() => { const d = document.createElement('div'); d.id = 'prompt-textarea'; d.contentEditable = 'true'; d.style.minHeight = '40px'; document.body.append(d); }, 800);` : ''}
          </script>`, u.searchParams.get('name') ?? 'Assistente');
      }
      case '/find':
        return html(`<p>Cálculo I, cálculo II e CÁLCULO III.</p><p>Álgebra linear.</p>`, 'Disciplinas');
      case '/ingles':
        // Tradução: página em inglês (lang "en"), com atributo e código.
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        return res.end(`<!doctype html><html lang="en"><title>English</title><body>
          <p id="t">The browser is fast and private.</p>
          <p>It does not send your data to anyone, and you can use it with your own accounts on the web.
          This is the main reason it was made, and it is not going to change in the future.</p>
          <input id="busca" placeholder="Search the web"><p><code>npm install apollo</code></p></body></html>`);
      case '/portugues':
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        return res.end(`<!doctype html><html lang="pt-BR"><title>Português</title><body>
          <p>O navegador é rápido e não envia seus dados para ninguém. Você pode usar com as suas contas, e isso
          também vale para os sites da faculdade. Foi feito para ser leve, mas com tudo que é preciso para o dia a dia.</p></body></html>`);
      case '/pwa-header':
        // Como o Azure Portal e o Azure DevOps: cabeçalho marcado como "arrastar a janela" (para o
        // modo aplicativo/PWA), com a busca dentro.
        return html(`<style>header { -webkit-app-region: drag !important; app-region: drag !important; height: 48px; background: #0078d4; }
          #busca { margin: 8px; }</style><header id="topo"><input id="busca" placeholder="Pesquisar"></header><p>Conteúdo</p>`, 'Portal');
      case '/ctx':
        // Menu de contexto: link, imagem, campo com palavra errada, texto.
        return html(`<p id="texto">Universidade Federal</p>
          <p><a id="link" href="/page?title=Destino">Ir ao destino</a></p>
          <p><img id="img" src="/pixel" width="60" height="60" style="background:#c33"></p>
          <p><input id="campo" spellcheck="true" value="xyzzyq" style="width:300px"></p>`, 'Contexto');
      case '/codigo':
        // Segunda etapa do login: o código do app autenticador (6 caixinhas, como muitos bancos).
        return html(`<p>Digite o código do app autenticador</p><div class="otp">${
          Array.from({ length: 6 }, (_, i) => `<input id="d${i}" maxlength="1" inputmode="numeric">`).join('')}</div>`, 'Verificação');
      case '/autenticador': {
        // Configurar o app autenticador: QR code com o otpauth:// e o campo para confirmar o código.
        const uri = u.searchParams.get('uri');
        const page = (img: string) => html(`<h1>Ative a verificação em 2 etapas</h1>${img}
          <label>Código <input id="codigo" autocomplete="one-time-code" maxlength="6"></label>`, 'Autenticador');
        if (!uri) return page('<p>Chave: JBSW Y3DP EHPK 3PXP</p>');
        void QRCode.toDataURL(uri, { margin: 2, scale: 6 }).then((src) => page(`<img src="${src}" width="300" height="300">`));
        return;
      }
      case '/passkeys':
        // Como um site com passkeys: recebe as opções do servidor (JSON) e devolve a resposta (JSON).
        // Regressão: como o GitHub (modo estrito), troca o toJSON da credencial antes de usar.
        return html(`<script>
          'use strict';
          window.resultado = null;
          const fim = (p, criar) => p.then((c) => { const proprio = c.toJSON; c.toJSON = () => proprio.call(c); window.resultado = JSON.stringify({ ok: c.toJSON(),
              instancia: c instanceof PublicKeyCredential && c.response instanceof (criar ? AuthenticatorAttestationResponse : AuthenticatorAssertionResponse) }); })
            .catch((e) => { window.resultado = JSON.stringify({ erro: e.name }); });
          window.criar = (o) => { window.resultado = null; fim(navigator.credentials.create({ publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(o) }), true); return true; };
          window.entrar = (o, condicional) => { window.resultado = null; window.ctl = new AbortController();
            fim(navigator.credentials.get({ publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(o), signal: window.ctl.signal,
              ...(condicional ? { mediation: 'conditional' } : {}) }), false); return true; };
        </script>ok`, 'Passkeys');
      case '/iconpage':
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); // o ícone precisa estar no <head>
        return res.end(`<!doctype html><head><title>${u.searchParams.get('title') ?? 'Com ícone'}</title><link rel="icon" href="/icon.png"></head><body>ok</body>`);
      case '/icon.png':
        res.writeHead(200, { 'content-type': 'image/png' });
        return res.end(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
      case '/pixel':
        res.writeHead(200, { 'content-type': 'image/gif' });
        return res.end(Buffer.from('R0lGODlhAQABAAAAACw=', 'base64'));
      case '/embed':
        // Página em 127.0.0.1 que pede uma imagem a localhost (terceiro).
        return html(`<img src="http://localhost:${port}${u.searchParams.get('src') ?? '/pixel'}">`, u.searchParams.get('title') ?? 'embed');
      case '/ads/banner.js':
        res.writeHead(200, { 'content-type': 'text/javascript' });
        return res.end('window.anuncioCarregou = true;');
      case '/track/pixel.gif':
        res.writeHead(200, { 'content-type': 'image/gif' });
        return res.end(Buffer.from('R0lGODlhAQABAAAAACw=', 'base64'));
      case '/file': {
        // Download: anexo pequeno com o nome pedido.
        const name = u.searchParams.get('name') ?? 'arquivo.txt';
        res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': '2048',
          'content-disposition': `attachment; filename="${name}"` });
        return res.end(Buffer.alloc(2048, 65));
      }
      case '/slow-file': {
        // Download lento (1 MB em ~6 s): dá tempo de pausar/cancelar.
        const total = 1024 * 1024;
        res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': String(total),
          'content-disposition': 'attachment; filename="grande.bin"' });
        let sent = 0;
        const timer = setInterval(() => {
          if (res.destroyed) { clearInterval(timer); return; }
          const n = Math.min(16 * 1024, total - sent);
          sent += n;
          res.write(Buffer.alloc(n, 66));
          if (sent >= total) { clearInterval(timer); res.end(); }
        }, 100);
        req.on('close', () => clearInterval(timer));
        return;
      }
      case '/slow': {
        // Página lenta: responde depois de ?ms (simula rede/CI lentos).
        const ms = Number(u.searchParams.get('ms') ?? 1500);
        setTimeout(() => html('ok', u.searchParams.get('title') ?? 'Lenta'), ms);
        return;
      }
      case '/headers':
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify(req.headers));
      case '/set-cookie':
        res.writeHead(200, {
          'content-type': 'text/html',
          // Persistente (Max-Age): tem que sobreviver ao reinício.
          'set-cookie': `login=${u.searchParams.get('v')}; Max-Age=86400; Path=/; SameSite=Lax`,
        });
        return res.end('<title>cookie</title>ok');
      case '/cookie': return html(req.headers.cookie ?? '', 'cookie');
      case '/form':
        // Formulário "não enviado": pede confirmação ao sair (precisa de um clique antes).
        return html(`<input id="campo"><script>
          addEventListener('beforeunload', (e) => { e.preventDefault(); e.returnValue = ''; });
        </script>`, 'Formulário');
      // Vídeo com som num blob: (como o YouTube, que usa MSE): grava 1,5 s de canvas + oscilador e
      // toca em loop. Velocidade e reforço de volume funcionam nele (numa stream ao vivo, não).
      case '/video-sound':
        return html(`<canvas width="64" height="64"></canvas><video autoplay loop style="width: 480px; height: 270px"></video><script>
          const c = document.querySelector('canvas'); const g = c.getContext('2d'); let n = 0;
          setInterval(() => { g.fillStyle = n++ % 2 ? '#c33' : '#33c'; g.fillRect(0, 0, 64, 64); }, 50);
          const ac = new AudioContext(); const o = ac.createOscillator(); const d = ac.createMediaStreamDestination(); o.connect(d); o.start();
          const s = c.captureStream(20); s.addTrack(d.stream.getAudioTracks()[0]);
          const rec = new MediaRecorder(s); const parts = [];
          rec.ondataavailable = (e) => parts.push(e.data);
          rec.onstop = () => { o.stop(); document.querySelector('video').src = URL.createObjectURL(new Blob(parts, { type: rec.mimeType })); };
          rec.start(); setTimeout(() => rec.stop(), 1500);</script>`, 'Video com som');
      case '/video':
        // Vídeo tocando (gerado no próprio navegador, sem arquivo nem som).
        return html(`<canvas width="64" height="64"></canvas><video muted autoplay style="width: 480px; height: 270px"></video><script>
          const c = document.querySelector('canvas'); const ctx = c.getContext('2d');
          setInterval(() => { ctx.fillStyle = '#' + Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0'); ctx.fillRect(0, 0, 64, 64); }, 50);
          document.querySelector('video').srcObject = c.captureStream(20);
        </script>`, 'Video',
        // ?tt=1: Trusted Types obrigatório, como no YouTube (innerHTML com texto comum é recusado).
        u.searchParams.get('tt') ? { 'content-security-policy': "require-trusted-types-for 'script'" } : {});
      case '/bench': {
        // Página "pesada" do benchmark: muito DOM, estilos, imagens e scripts, e pedidos que as
        // listas de bloqueio pegam (anúncio e rastreador de terceiros, como num site de notícias).
        const n = Number(u.searchParams.get('n') ?? 1500);
        const rows = Array.from({ length: n }, (_, i) => `<div class="item"><h3>Item ${i}</h3><p>Texto do item ${i} com <a href="/page?i=${i}">um link</a> e <b>negrito</b>.</p></div>`).join('');
        const imgs = Array.from({ length: 20 }, (_, i) => `<img src="/bench-img?i=${i}" width="64" height="64" alt="">`).join('');
        const third = u.searchParams.get('third') ?? '';
        const ads = third ? Array.from({ length: 10 }, (_, i) => `<img src="${third}/ads/banner.js?i=${i}" alt=""><img src="${third}/track/pixel.gif?i=${i}" alt="">`).join('') : '';
        return html(`<style>.item{padding:4px;border-bottom:1px solid #ddd}.item:nth-child(odd){background:#f6f6f6}</style>
          ${imgs}${ads}${rows}<script>for (let i = 0; i < 200; i++) { const d = document.createElement('span'); d.textContent = i; document.body.append(d); }</script>`,
        u.searchParams.get('title') ?? 'Bench');
      }
      case '/bench-img': {
        // PNG 1×1 (o tamanho na página vem do HTML); sem cache, cada carga pede de novo.
        res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store' });
        return res.end(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
      }
      case '/set-session-cookie':
        res.writeHead(200, {
          'content-type': 'text/html',
          // Sem Max-Age/Expires: cookie de SESSÃO (como os de login da Microsoft).
          'set-cookie': `sessao=${u.searchParams.get('v')}; Path=/; HttpOnly; SameSite=Lax`,
        });
        return res.end('<title>sessao</title>ok');
      default: res.writeHead(404); res.end();
    }
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as net.AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}`,
    thirdParty: `http://localhost:${port}`,
    hits,
    cookies,
    close: () => new Promise((r) => { server.closeAllConnections(); server.close(() => r()); }),
  };
}

// ------------------------------------------------------------ CDP

export class Cdp {
  private id = 0;
  private pending = new Map<number, (msg: { result?: unknown; error?: unknown }) => void>();
  private constructor(private ws: WebSocket) {
    ws.onmessage = (m) => {
      const msg = JSON.parse(String(m.data));
      this.pending.get(msg.id)?.(msg);
      this.pending.delete(msg.id);
    };
    // Conexão caiu (app fechou/travou): falha as chamadas pendentes em vez de esperar para sempre.
    ws.onclose = () => {
      for (const resolve of this.pending.values()) resolve({ error: 'conexão de depuração fechada' });
      this.pending.clear();
    };
  }

  static async connect(url: string): Promise<Cdp> {
    const ws = new WebSocket(url);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    return new Cdp(ws);
  }

  call<T = unknown>(method: string, params: object = {}): Promise<T> {
    return new Promise((resolve, reject) => {
      const i = ++this.id;
      this.pending.set(i, (msg) => (msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result as T)));
      this.ws.send(JSON.stringify({ id: i, method, params }));
    });
  }

  async eval<T = unknown>(expression: string): Promise<T> {
    const r = await this.call<{ result: { value: T }; exceptionDetails?: { text: string; exception?: { description?: string } } }>(
      'Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  }

  /** Clique real do mouse (mousedown + mouseup), não element.click(). */
  async mouseClick(selector: string, button: 'left' | 'right' = 'left'): Promise<void> {
    const p = await this.eval<{ x: number; y: number } | null>(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return null;
      el.scrollIntoView({ block: 'center', inline: 'center' }); // como o usuário: rola até ver
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    if (!p) throw new Error(`elemento não encontrado: ${selector}`);
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
      await this.call('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button, clickCount: 1 });
    }
  }

  /** Arrastar com o mouse de verdade: pressiona no elemento, move dx/dy em passos e solta. */
  async drag(selector: string, dx: number, dy = 0): Promise<void> {
    const p = await this.eval<{ x: number; y: number } | null>(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    if (!p) throw new Error(`elemento não encontrado: ${selector}`);
    await this.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
    await this.call('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', buttons: 1, clickCount: 1 });
    const steps = 8;
    for (let i = 1; i <= steps; i++) {
      await this.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x + (dx * i) / steps, y: p.y + (dy * i) / steps, button: 'left', buttons: 1 });
    }
    await this.call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x + dx, y: p.y + dy, button: 'left', buttons: 0, clickCount: 1 });
  }

  /** Duplo clique de verdade. */
  async doubleClick(selector: string): Promise<void> {
    const p = await this.eval<{ x: number; y: number }>(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    for (const clickCount of [1, 2]) {
      await this.call('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount });
      await this.call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount });
    }
  }

  /** Enter de verdade (evento confiável) no elemento, como o usuário faria. */
  async pressEnter(selector: string): Promise<void> {
    await this.eval(`document.querySelector(${JSON.stringify(selector)}).focus(); true`);
    await this.call('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await this.call('Input.dispatchKeyEvent', { type: 'char', key: 'Enter', text: '\r' });
    await this.call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  }

  /** Tecla de verdade na página (ex.: Ctrl+R): letra + modificadores (2 = Ctrl, 8 = Shift). */
  async pressKey(letter: string, modifiers = 2): Promise<void> {
    const key = letter.length === 1 ? letter.toLowerCase() : letter;
    const base = { key, code: letter.length === 1 ? `Key${letter.toUpperCase()}` : letter,
      windowsVirtualKeyCode: letter.length === 1 ? letter.toUpperCase().charCodeAt(0) : 0, modifiers };
    await this.call('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base });
    await this.call('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
  }

  close(): void { this.ws.close(); }
}

// ------------------------------------------------------------ Apollo

interface Target { type: string; url: string; webSocketDebuggerUrl: string }

/** Servidor Bitwarden falso (http em 127.0.0.1) servindo um cofre sintético. */
export async function startFakeBitwarden(clientSecret: string, tokenBody: object, syncBody: object) {
  const calls: string[] = [];
  // Itens gravados pelo Apollo entram no /sync seguinte (como num servidor de verdade).
  const sync = JSON.parse(JSON.stringify(syncBody)) as { ciphers: Record<string, unknown>[] };
  const writes: { method: string; id?: string; body: Record<string, any> }[] = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const u = new URL(req.url ?? '/', 'http://x');
      calls.push(u.pathname);
      const json = (status: number, obj: object) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
      if (u.pathname === '/identity/connect/token') {
        const form = new URLSearchParams(body);
        if (form.get('client_secret') !== clientSecret) return json(400, { error: 'invalid_client', error_description: '', message: 'Invalid client_id' });
        return json(200, tokenBody);
      }
      if (u.pathname === '/api/sync') {
        if (req.headers.authorization !== 'Bearer token-de-teste') return json(401, {});
        return json(200, sync);
      }
      if (u.pathname === '/api/ciphers' && req.method === 'POST') {
        const b = JSON.parse(body);
        const id = `novo-${writes.length}`;
        writes.push({ method: 'POST', id, body: b });
        sync.ciphers.push({ ...b, id, revisionDate: new Date().toISOString() });
        return json(200, { id });
      }
      const m = u.pathname.match(/^\/api\/ciphers\/(.+)$/);
      if (m && req.method === 'PUT') {
        const b = JSON.parse(body);
        writes.push({ method: 'PUT', id: m[1], body: b });
        const i = sync.ciphers.findIndex((c) => c.id === m[1]);
        sync.ciphers[i] = { ...sync.ciphers[i], ...b, id: m[1], revisionDate: new Date().toISOString() };
        return json(200, {});
      }
      json(404, {});
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as net.AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    calls,
    writes,
    close: () => new Promise<void>((r) => { server.closeAllConnections(); server.close(() => r()); }),
  };
}

/** Listas de bloqueio de teste (no lugar das reais): /ads/ = anúncio, /track/ = rastreador. */
export function testFilters(dir: string): Record<string, string> {
  const ads = path.join(dir, 'test-ads.txt');
  const tracking = path.join(dir, 'test-tracking.txt');
  fs.writeFileSync(ads, [
    '/ads/banner.js$third-party',
    '127.0.0.1##.anuncio',                       // cosmético do site
    '##.ad-slot-generico',                       // cosmético genérico (via DOM)
    '127.0.0.1##+js(set-constant, adsEnabled, false)', // scriptlet
    '127.0.0.1##+js(json-prune, anuncioA)',            // dois json-prune juntos (como no YouTube)
    '127.0.0.1##+js(json-prune, anuncioB)',
  ].join('\n') + '\n');
  fs.writeFileSync(tracking, '/track/pixel.gif$third-party\n');
  // Recursos do uBlock (scriptlets) baixados pelo build (scripts/build-filters.mjs).
  const resources = path.join(ROOT, '.cache/filters',
    createHash('sha256').update(RESOURCES_URL).digest('hex').slice(0, 16) + '.txt');
  if (!fs.existsSync(resources)) throw new Error('rode `npm run build` antes (recursos do uBlock em .cache/filters)');
  return { APOLLO_TEST_FILTERS_ADS: ads, APOLLO_TEST_FILTERS_TRACKING: tracking, APOLLO_TEST_FILTERS_RESOURCES: resources };
}

export function tempProfile(): { dir: string; cleanup: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apollo-e2e-'));
  return {
    dir,
    cleanup: () => {
      // Processos auxiliares do Chromium podem gravar por alguns ms depois de o app sair.
      try {
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
      } catch (err) {
        console.warn(`[e2e] não consegui apagar ${dir}: ${(err as Error).message}`);
      }
    },
  };
}

// Rede de segurança: se o processo de testes sair, nenhum Electron fica para trás.
const running = new Set<ChildProcess>();
process.once('exit', () => { for (const p of running) p.kill('SIGKILL'); });

/** Chama o Apollo de novo (como um link clicado em outro programa): a cópia nova entrega o link e sai. */
export function launchSecond(userData: string, args: string[]): Promise<number | null> {
  const headless = process.platform === 'linux' && !process.env.APOLLO_E2E_SHOW ? ['--ozone-platform=headless'] : [];
  const mute = process.env.APOLLO_E2E_SOUND ? [] : ['--disable-audio-output'];
  const p = spawn(electronBin, [ROOT, ...headless, ...mute, ...args], { env: { ...process.env, APOLLO_USER_DATA: userData, APOLLO_SUGGEST_API: '' }, stdio: 'ignore' });
  return new Promise((resolve) => p.once('exit', resolve));
}

export class Apollo {
  ui!: Cdp;
  private mainCdp: Cdp | null = null;
  private inspectPort: number | null = null;
  private port = 0;
  private constructor(private proc: ChildProcess, readonly userData: string) {}

  /**
   * Processo principal (inspetor do Node). Só com env APOLLO_TEST_HOOKS=1 no launch:
   * `globalThis.__apolloTest.browser` é o Browser (ex.: o último menu de contexto).
   */
  async main(): Promise<Cdp> {
    if (this.mainCdp) return this.mainCdp;
    await waitFor(() => this.inspectPort, 'porta do inspetor (lance com { APOLLO_TEST_HOOKS: "1" })');
    const t = await waitFor(async () => {
      const list = await (await fetch(`http://127.0.0.1:${this.inspectPort}/json/list`)).json() as Target[];
      return list[0];
    }, 'inspetor do processo principal');
    this.mainCdp = await Cdp.connect(t.webSocketDebuggerUrl);
    return this.mainCdp;
  }

  /** Abre o Apollo (build/) num perfil. Rode `npm run build` antes. */
  static async launch(userData: string, env: Record<string, string> = {}, args: string[] = []): Promise<Apollo> {
    // Porta 0: o Chromium escolhe uma livre e a anota em <perfil>/DevToolsActivePort.
    // Regressão: com os testes em paralelo, um Apollo não abriu ("fetch failed" na porta).
    // Escolher a porta aqui (freePort) e só depois o Electron abri-la deixa uma janela em que
    // outro teste pode pegá-la; com a porta 0 não há essa janela.
    try { fs.rmSync(path.join(userData, 'DevToolsActivePort')); } catch { /* não existia */ }
    // Sem janelas na tela (Linux): o Chromium desenha em memória. APOLLO_E2E_SHOW=1 mostra as janelas.
    // Tela virtual do tamanho de um monitor comum (o padrão do modo headless é pequeno demais).
    const headless = process.platform === 'linux' && !process.env.APOLLO_E2E_SHOW
      ? ['--ozone-platform=headless', '--ozone-override-screen-size=1600,1000'] : [];
    // Inspetor do processo principal também na porta 0: o Node anota a escolhida no stderr
    // ("Debugger listening on ws://127.0.0.1:PORTA/…"). Regressão: escolhida antes (freePort),
    // com os testes em paralelo outro processo a pegava e o inspetor não respondia.
    const inspect = env.APOLLO_TEST_HOOKS ? ['--inspect=127.0.0.1:0'] : [];
    // Sem som nos alto-falantes/fone (a página "toca", o Apollo vê o som, ninguém ouve).
    // APOLLO_E2E_SOUND=1 deixa o som sair.
    const mute = process.env.APOLLO_E2E_SOUND ? [] : ['--disable-audio-output'];
    const proc = spawn(electronBin, [...inspect, ROOT, '--remote-debugging-port=0', ...headless, ...mute, ...args], {
      // APOLLO_SUGGEST_API vazio: os testes nunca pedem sugestões ao Google de verdade.
      // Assistentes do painel de IA: página em branco no lugar dos sites reais (sem internet).
      env: { ...process.env, APOLLO_USER_DATA: userData, ELECTRON_ENABLE_LOGGING: '0', APOLLO_SUGGEST_API: '',
        APOLLO_TEST_AI_SITES: JSON.stringify({ claude: 'about:blank#claude', chatgpt: 'about:blank#chatgpt', gemini: 'about:blank#gemini' }), ...env },
      stdio: ['ignore', 'ignore', inspect.length || process.env.APOLLO_E2E_LOG ? 'pipe' : 'ignore'],
    });
    const app = new Apollo(proc, userData);
    if (proc.stderr) {
      let buf = '';
      proc.stderr.on('data', (d: Buffer) => {
        if (process.env.APOLLO_E2E_LOG) process.stderr.write(d);
        if (app.inspectPort || !inspect.length) return;
        buf += d.toString();
        const m = buf.match(/Debugger listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
        if (m) { app.inspectPort = Number(m[1]); buf = ''; }
      });
    }
    running.add(proc);
    proc.once('exit', () => running.delete(proc));
    try {
      app.port = await waitFor(() => {
        try { return Number(fs.readFileSync(path.join(userData, 'DevToolsActivePort'), 'utf8').split('\n')[0]) || null; } catch { return null; }
      }, 'porta de depuração do Apollo', 20_000);
      const ui = await waitFor(async () => (await app.targets()).find((t) => t.url.startsWith('apollo://ui')), 'janela do Apollo', 20_000);
      app.ui = await Cdp.connect(ui.webSocketDebuggerUrl);
      // A janela aparece antes de o preload expor window.apollo: espera.
      await waitFor(() => app.ui.eval<boolean>(`typeof window.apollo?.onState === 'function'`), 'API da UI');
      await app.ui.eval(`window.__s = null; window.apollo.onState((s) => { window.__s = s; }); true`);
      await waitFor(() => app.state(), 'primeiro estado da UI');
    } catch (err) {
      // Nunca deixa um Electron órfão rodando (travaria a bateria inteira).
      proc.kill('SIGKILL');
      throw err;
    }
    return app;
  }

  async targets(): Promise<Target[]> {
    return (await fetch(`http://127.0.0.1:${this.port}/json/list`)).json() as Promise<Target[]>;
  }

  /** Página de uma aba (por prefixo de URL). */
  async page(urlPrefix: string): Promise<Cdp> {
    const t = await waitFor(async () => (await this.targets()).find((x) => x.type === 'page' && x.url.startsWith(urlPrefix)),
      `página ${urlPrefix}`);
    return Cdp.connect(t.webSocketDebuggerUrl);
  }

  async send(cmd: UiCommand | Record<string, unknown>): Promise<void> {
    await this.ui.eval(`window.apollo.send(${JSON.stringify(cmd)}); true`);
  }

  /** Estado mais recente empurrado para a UI (força um push com tab:focus). */
  async state(): Promise<UiState> {
    await this.send({ type: 'tab:focus' });
    await sleep(50);
    return this.ui.eval<UiState>('window.__s');
  }

  /** Espera o estado satisfazer `pred` (síncrono: para esperar a UI/página use waitFor). */
  async until(pred: (s: UiState) => boolean | undefined | null | '' | 0, what: string, timeout?: number): Promise<UiState> {
    let last: UiState | null = null;
    try {
      return await waitFor(async () => {
        const s = await this.state();
        last = s;
        const ok = pred(s) as unknown;
        if (ok instanceof Promise) throw new Error('until() recebeu predicado assíncrono; use waitFor');
        return ok ? s : null;
      }, what, timeout);
    } catch (err) {
      // Diagnóstico: onde a aba ativa estava quando o tempo acabou.
      const s = last as UiState | null;
      const t = s?.tabs.find((x) => x.id === s.activeTabId);
      throw new Error(`${(err as Error).message} | aba ativa: ${t ? JSON.stringify({ url: t.url, title: t.title, loading: t.loading, canGoBack: t.canGoBack, dormant: t.dormant }) : '—'}`);
    }
  }

  activeTab(s: UiState) { return s.tabs.find((t) => t.id === s.activeTabId)!; }

  /** Fecha como o usuário fecharia (grava cookies e banco). */
  async quit(): Promise<void> {
    this.mainCdp?.close();
    this.mainCdp = null;
    if (this.proc.exitCode !== null) return;
    const exited = new Promise((r) => this.proc.once('exit', r));
    // Se não fechar sozinho em 10 s, mata (e o teste que depende disso falha depois).
    const timer = setTimeout(() => this.proc.kill('SIGKILL'), 10_000);
    try {
      const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${this.port}/json/version`,
        { signal: AbortSignal.timeout(2000) })).json() as Target;
      const browser = await Cdp.connect(webSocketDebuggerUrl);
      // O app fecha antes de responder: não esperar a resposta.
      browser.call('Browser.close').catch(() => {});
    } catch {
      this.proc.kill('SIGTERM');
    }
    await exited;
    clearTimeout(timer);
    this.ui?.close();
  }
}

/**
 * Proxy HTTP de teste (com usuário e senha): responde ele mesmo às páginas pedidas por ele
 * (não sai para a internet). "trace.example" imita o endereço que o "Testar" do Apollo usa.
 */
export async function startProxy(user: string, pass: string) {
  const seen: string[] = [];
  let authFailures = 0;
  const expected = 'Basic ' + Buffer.from(`${user}:${pass}`).toString('base64');
  const server = http.createServer((req, res) => {
    if (req.headers['proxy-authorization'] !== expected) {
      authFailures++;
      res.writeHead(407, { 'proxy-authenticate': 'Basic realm="teste"', 'content-type': 'text/plain' });
      return res.end('auth');
    }
    seen.push(req.url ?? '');
    const u = new URL(req.url ?? '/', 'http://x');
    if (u.hostname === 'trace.example') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      return res.end('fl=1\nip=203.0.113.5\nloc=BR\n');
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><title>${u.searchParams.get('title') ?? 'Proxy'}</title><body>via proxy</body>`);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as import('node:net').AddressInfo).port;
  return { port, seen, authFailures: () => authFailures, close: () => new Promise<void>((r) => server.close(() => r())) };
}
