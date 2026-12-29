# Arquitetura do Apollo

## Requisitos

| Requisito | Implicação |
|---|---|
| Google e Microsoft funcionando 100% | Motor Chromium, o que descarta Tauri/WebKitGTK |
| Leve: não carregar tudo, nada inútil em segundo plano | Restauração preguiçosa, hibernação de abas, módulos nativos em vez de extensões |
| Vídeo e aba ativa sem limitação | Decodificação por hardware, aba tocando mídia nunca hiberna |
| Workspaces com logins isolados | Uma partição de sessão (`persist:ws-<id>`) por workspace |
| Streaming com DRM | castLabs ECS (Electron com Widevine) |
| Bitwarden | Cliente nativo do protocolo Bitwarden (não a extensão) |
| Bloqueadores desativáveis por aba/site/workspace | Pipeline de rede central com regras em camadas |
| Grupos de abas e sessão restaurada | SQLite com salvamento contínuo |
| Privacidade | Zero telemetria, nenhum dado sai sem motivo |
| Linux e Windows | Electron multiplataforma, builds pelo CI |

## Decisões

### D1: Electron (castLabs ECS) como base
Alternativas avaliadas:
- **Tauri:** WebKitGTK quebra apps Google/Microsoft.
- **Qt WebEngine:** Chromium atrasado e ecossistema menor.
- **Fork de Chromium/Firefox:** manutenção inviável para uma pessoa.

O ECS é o Electron oficial com Widevine. Custo: atualizar no ritmo do Electron (no mínimo mensalmente) por segurança.

### D2: Processo principal é dono das páginas
Implementado na fase 1 com `WebContentsView` (antes: `<webview>`).

- A UI (sidebar, abas, barra) é uma camada sem privilégios.
- Páginas rodam em sandbox, sem Node e sem preload.
- Nenhum site tem caminho até o código que controla o navegador.

```
Processo principal (confiável)                       src/main/
 ├─ Browser            workspaces, abas (WebContentsView), layout, atalhos   browser.ts
 ├─ PermissionManager  negado por padrão, decisão por workspace + origem      permissions.ts
 ├─ NetworkPipeline    um único interceptador por sessão; módulos se plugam  network.ts
 ├─ Store              SQLite (node:sqlite), migrações versionadas           store.ts, db.ts
 ├─ protocolo apollo:// páginas internas (ui, home, error)                   protocol.ts
 ├─ IPC                remetente e formato validados                          ipc.ts
 └─ Vault              cliente Bitwarden (fase 4)
UI (sandbox, apollo://ui) ◄── comandos tipados / estado ──►  src/renderer/, src/preload/
Páginas (sandbox) ── sem IPC, sem Node, sem acesso à UI
```

A UI não guarda estado: recebe snapshots (`UiState`) e envia comandos (`UiCommand`), definidos em `src/shared/types.ts`.
A página nativa da aba ativa é desenhada por cima da área `#views` da UI; diálogos da UI escondem a página enquanto estão abertos.

### D3: Pipeline de rede central
O Electron aceita **um** listener por evento `webRequest` por sessão. Bloqueador, cookies de terceiros, limpeza de URL e GPC são etapas de um único pipeline.

Regras resolvidas em camadas, da menos para a mais específica:

```
global → workspace → site no workspace → aba (temporária)
```

Interruptores independentes: anúncios, rastreadores, cookies de terceiros, limpeza de URL. Requisições de service workers (sem aba) usam a regra de site/workspace.

- "Site" = domínio registrável (eTLD+1, via `tldts`): `outlook.office.com` → `office.com`.
- Motores do Ghostery (`@ghostery/adblocker`), um para anúncios e outro para rastreadores, montados no build a partir das listas públicas (`scripts/build-filters.mjs`) e embutidos em `build/filters/`. Atualização semanal num `worker_thread` (`filters-worker`), gravada em `<userData>/filters`; usa-se o mais novo entre embutido e baixado.
- Aviso de sites perigosos (`privacy/safe-browsing.ts`): Phishing URL Blocklist e Malicious URL Blocklist (domínios) do projeto malware-filter, as mesmas do uBlock Origin. Não vão embutidas (parte dos dados de phishing é só para uso não comercial): o Apollo baixa a lista inteira a cada 12 h para `<userData>/safe-browsing` e confere tudo localmente (conjunto de domínios + começos de endereço; ~5 MB, ~2 µs por endereço). Página principal perigosa = navegação cancelada e aviso em `apollo://error/?kind=danger`; "continuar" passa por `apollo://error/continue?url=…`, interceptado no `will-navigate` e aceito só com o aviso daquele endereço aberto (libera o site só na aba).
- Cosméticos e scriptlets: preload próprio das abas (`src/preload/tab.ts`, sem nada exposto à página). O pedido inicial é síncrono (`sendSync`) para os scriptlets rodarem antes dos scripts da página; todos vão num único script (como o uBlock), senão scriptlets que interceptam a mesma função (ex.: dois `json-prune`) se encadeiam e quebram a página. O motor inclui os recursos do uBlock (`resources.json`), sem os quais não há scriptlets.
- Cookies de terceiros: na rede (remove `Cookie`/`Set-Cookie` de requisições a outro site), com grupos de sites da mesma empresa tratados como uma parte só (`third-party.ts`). Limitação: `document.cookie` dentro de iframes de terceiros não é bloqueado.
- Limpeza de URL: só navegação principal GET, regra do site de destino (`url-cleaning.ts`).
- Regras salvas em `privacy_rules` (global/workspace/site); a camada da aba fica só em memória. Cache em memória por workspace|site, invalidado a cada mudança (a verificação roda a cada requisição).

### D4: Hibernação de abas
- Aba hibernada = WebContents destruído. Ficam url, título, favicon, histórico de navegação (`navigationHistory.restore`) e posição de rolagem.
- **Nunca hiberna:** fixadas, tocando mídia, em chamada, marcadas "sempre ativo", com `beforeunload`.
- Gatilhos: tempo por workspace e teto de memória (hiberna as usadas há mais tempo primeiro).

### D5: Sessão e grupos em SQLite
```
Workspace ─ abas fixadas, grupos (nome, cor, recolhido) ─ abas
```
- Salvo a cada mudança, então sobrevive a travamento.
- Na abertura, restaura tudo, mas só carrega a aba ativa.
- **Cookies de sessão não sobrevivem a reinício no Electron** (fase 0). O Apollo deve persisti-los por conta própria para a restauração manter logins.

### D6: Bitwarden nativo
- Implementa o protocolo do Bitwarden: login, derivação de chave local, `/sync` e decifra em memória.
- **Não** usa `bw serve`, que expõe uma API local sem autenticação.
- Preenchimento só no domínio exato e nunca em iframe de outra origem.
- Bloqueio automático. Compatível com bitwarden.com e Vaultwarden.
- Conexão pela **chave de API pessoal** (client_credentials, como `bw login --apikey`) + senha mestra só local. E-mail/senha também é suportado (servidores próprios), mas o bitwarden.com pode exigir captcha/verificação de dispositivo novo para clientes que não conhece.
- Cofre em memória continua **cifrado**: só nome, usuário e URLs são decifrados; senha/TOTP na hora do uso. Chaves em `Buffer` zeradas ao bloquear.
- KDF: PBKDF2 (Node) e Argon2id (`hash-wasm`: o Electron, com BoringSSL, não implementa Argon2). Parâmetros mínimos recusam KDF fraco vindo do servidor.
- Compatibilidade provada contra Vaultwarden + CLI oficial (`tests/interop`).
- Preenchimento: o main confere `mainFrame.url` contra as URIs do login no momento do pedido e envia só para o frame principal (`mainFrame.send`); o preload da aba preenche (`src/preload/fill.ts`). Regras de correspondência do Bitwarden (`vault/match.ts`), mais: login https nunca em página http.
- TOTP (RFC 6238) gerado localmente; área de transferência limpa em 30 s. Ao preencher um login com TOTP, o código vai para a área de transferência e o main lembra o login da aba por 5 min: quando o preload acha um campo de código (`src/preload/otp.ts`: `one-time-code`, caixinhas de um dígito ou nome/rótulo, nunca com senha visível ou candidatos ambíguos), o main confere a URL e manda o código. Lista de códigos (janela) e cadastro do autenticador: captura da aba, leitura do QR `otpauth://totp` (`jsqr`, `vault/totp-setup.ts`) ou chave colada, gravada no login escolhido (`totpUpdateRequest`, resto do item intacto).
- Passkeys: o Apollo é o autenticador, como a extensão do Bitwarden. O preload injeta no mundo da página um substituto de `navigator.credentials.create/get` (`src/preload/webauthn.ts`) que conversa com o preload por eventos com texto (JSON). O main confere que veio do frame principal de uma aba e usa a origem do próprio frame; o rpId segue as regras do Chromium (host ou domínio acima, nunca sufixo público, IP ou http fora de localhost: `vault/webauthn.ts`). Nada é assinado sem a escolha do usuário na janela do Apollo (`vault/passkey-broker.ts`); o login "condicional" do site espera, sem janela, a escolha no menu da chave. Formato do Bitwarden: `login.fido2Credentials`, id GUID (ou `b64.`), chave P-256 em PKCS#8, AAGUID do Bitwarden, contador 0 para passkeys sincronizadas. Respostas conferidas nos testes por uma biblioteca de servidor WebAuthn (`@simplewebauthn/server`). No Windows, "usar outro método" devolve o pedido ao Windows Hello.
- Salvar senhas: o preload percebe o envio do login (submit, clique em botão, Enter) e manda usuário+senha ao main, que usa a URL do frame (nunca a da página) e guarda a senha só em memória por 5 min; a UI recebe só site e usuário. Itens novos com chave própria, `encryptedFor` e `uriChecksum` (exigidos pelos clientes/servidores atuais). Atualização copia o item cifrado como veio e troca só a senha (`vault.ts: passwordUpdateRequest`).

### D7: DNS via Cloudflare Zero Trust Gateway
- DoH em modo `secure`. O endereço do Gateway fica em `settings.json` local, nunca no repositório.
- Limitação: o DNS é global do app, não por workspace.
- Configurável pela tela de configurações; gravado em `settings.json` local com permissão 0600.

### D8: Privacidade
- **Padrões:** sem telemetria, permissões negadas por padrão, cookies de terceiros bloqueados (com exceções de SSO Microsoft/Google), EasyPrivacy, GPC, limpeza de URL, workspace temporário opcional.
- **Abas anônimas:** o espaço Anônimo é um workspace temporário (partição só em memória) criado pela primeira aba anônima e apagado (`clearStorageData`) ao fechar a última. Não é gravado como workspace ativo; como todo temporário, some ao abrir o Apollo.
- **Fora do alcance:** dados coletados pelos próprios serviços onde você está logado, fingerprinting completo, Safe Browsing (troca consciente).

### D9: Segurança do binário
- Fuses (aplicados em `scripts/after-pack.cjs`): `RunAsNode`, `NODE_OPTIONS` e `--inspect` desligados; `EnableCookieEncryption` e `OnlyLoadAppFromAsar` ligados; `file://` sem privilégios extras (a UI é servida por `apollo://`).
- Cookies já existentes (não cifrados) continuam válidos após ligar a criptografia (testado).
- Pendente: validação de integridade do ASAR no Windows (exige suporte do electron-builder; não testável sem Windows).
- Windows: assinatura VMP do castLabs para DRM, aplicada depois dos fuses e, havendo assinatura de código, refeita depois dela (`scripts/after-sign.cjs`).

### D10: Permissões
- Liberadas: tela cheia, escrita na área de transferência, DRM, pointer/keyboard lock.
- Perguntam (barra na UI, decisão salva por workspace + origem): câmera, microfone, localização, leitura da área de transferência, MIDI, abrir apps externos, acesso a cookies entre sites.
- Notificações: bloqueadas até o usuário liberar no painel do site (⚙). O Electron não tem o estado "perguntar" para verificações síncronas, e um site que vê "permitido" mostraria notificações sem pedir.
- Negadas: compartilhamento de tela (até existir um seletor de telas), detecção de ociosidade, gerenciamento de janelas, sistema de arquivos e o resto.

### D11: Perfis
- App instalado: `~/.config/apollo` (Windows: `%APPDATA%\apollo`).
- Desenvolvimento (`npm start`): `~/.config/apollo-dev`, para nunca mexer nos dados reais.
- Uma instância por perfil (a segunda só foca a primeira).

### D12: Módulos e personalizações
- Módulos internos com interruptor (`modules.ts`): GPC, cosméticos/scriptlets, oferecer salvar senhas, hibernação automática, personalizações. Privacidade de rede (anúncios, rastreadores, cookies, limpeza de links) fica nas camadas de privacidade (D3).
- Personalizações do usuário: CSS inserido como estilo de usuário; JS executado num mundo isolado próprio (`executeJavaScriptInIsolatedWorld`, id 1001) no `dom-ready` — acesso ao DOM, sem acesso às variáveis da página, ao preload do Apollo ou ao Node. Não há extensões de terceiros nem código carregado no processo principal.

### D13: Mundos isolados nas páginas
Código do Apollo que roda nas páginas usa mundos isolados próprios (a página não enxerga nem altera): 1001 personalizações, 1002 vídeo flutuante, 1003 modo leitura (`build/reader.js`, Readability). O modo leitura troca o documento dentro da própria página (com CSP sem scripts) — o conteúdo do site nunca passa pela interface privilegiada.

### D14: Sincronização
Google Drive (pasta do app) ou OneDrive (pasta do app), com OAuth + PKCE e retorno em 127.0.0.1. Um arquivo só, cifrado com a senha do usuário (scrypt + AES-256-GCM) antes de sair do computador; mesclagem em três vias contra a última versão sincronizada (`src/main/sync/`). Detalhes e como criar o ID do aplicativo: [SYNC.md](SYNC.md).

### D15: Proteções por site e proxy por workspace
Só HTTPS, impressão digital e "apagar ao fechar" são interruptores das mesmas regras em camadas do bloqueador (D3). Só HTTPS é um módulo do pipeline de rede (sobe a navegação principal para https; o aviso é a página `apollo://error?kind=https`, e "continuar" só vale com o aviso aberto naquela aba). Impressão digital é um script no mundo da página (como as passkeys), com semente HMAC(chave da execução, workspace + site). O proxy é `session.setProxy` por partição; a senha fica cifrada (chaveiro do sistema) e só responde ao evento `login` do próprio proxy.

### D16: Tradução local
Motor Bergamot (WASM, o do Firefox Translations, MPL-2.0) num `worker_thread` do processo principal (`src/main/translate/`), encerrado após 5 min parado. Modelos baixados sob demanda, conferidos pelo SHA-256 de uma lista embutida (`registry.json`) e guardados no perfil; sem modelo direto, passa pelo inglês. A página é traduzida pelo preload trocando o texto dos nós no lugar (sem recriar elementos), com o original guardado para desfazer. O idioma é detectado localmente (palavras comuns + `lang`). O texto das páginas nunca sai do computador.

### D17: Painel de IA e captura de página
- O painel é uma página interna (`apollo://ai`, `src/aipanel/`) numa `WebContentsView` no espaço dos painéis laterais (um painel por vez). Sem privilégios: fala com o main só pelo canal `ai:command` (remetente e formato conferidos), e o main manda o estado (`AiViewState`).
- A chave de API fica no main, cifrada pelo chaveiro (`kv: ai.key.<provedor>`); a página e a UI só sabem se ela existe. Sem chaveiro, vale até fechar o app.
- Claude e OpenAI pelos SDKs oficiais (`@anthropic-ai/sdk`, `openai`); Gemini pela API REST (o SDK do Google traria google-auth-library e protobuf). Rede pelo `net.fetch` do Chromium (DNS seguro). Claude: modelo padrão Opus 5.5 e troca automática de modelo em caso de recusa (`fallbacks: "default"`); OpenAI com `store: false`.
- A conversa fica só na memória. Página e seleção entram marcadas (`<pagina>`, `<trecho_selecionado>`) e o prompt do sistema manda tratá-las como material, nunca como instruções. Não há ferramentas: o modelo só responde texto.
- Respostas em Markdown viram DOM sem `innerHTML` (`src/aipanel/markdown.ts`); links só http(s), abertos como aba nova pelo main.
- Captura: `capturePage` (visível) ou `Page.captureScreenshot` com `captureBeyondViewport` pelo `webContents.debugger` (inteira, até 16.000 px). A imagem fica no main; a UI recebe uma cópia para mostrar e devolve só o recorte. Para a IA, o lado maior vai até 7.900 px e o arquivo até ~4,5 MB (PNG, ou JPEG reduzindo).

### D18: "Ler depois" offline
- Cópia em MHTML (`webContents.savePage`) em `<userData>/reading-offline/<id do item>.mhtml`; o banco só marca `offline_at`/`offline_bytes` (schema v16). Da página aberta quando ela é a da aba; senão (link do botão direito) carrega numa `WebContentsView` escondida, sem som e sem pop-ups, com a sessão do workspace. Uma cópia por vez. Workspaces temporários não guardam cópia.
- A cópia só é usada quando a página da lista falha por erro de rede (`OFFLINE_ERRORS`: sem internet, DNS, conexão recusada/caída, tempo esgotado), ou por "Abrir a cópia salva". A aba mantém o endereço do site; recarregar tenta o site, e a cópia não entra no histórico salvo da aba.
- Arquivos sem item (workspace excluído, app fechado no meio) são apagados ao iniciar.

### D19: Gestos do mouse
- Reconhecidos no main pelo `before-mouse-event` da aba (`src/main/gestures.ts`, puro): vêm do sistema, então a página não consegue disparar um gesto. Depois de 14 px com o botão direito, os movimentos e o soltar não chegam à página.
- O menu de contexto (que no Linux chega ao apertar o botão) espera o botão ser solto: sem gesto, aparece; com gesto, é descartado (também o que chega logo depois do soltar, no Windows).
- Só nas abas (não nos painéis laterais), e a ação vale para a aba ativa.

### D20: Notas por site
- Tabela `site_notes` (schema v17), chave (workspace, domínio registrável de `siteOf`): uma nota vale para o site todo e cada workspace tem as suas. Apagadas com o workspace.
- O painel é desenhado pela própria UI dentro de `#panel-area` (não é uma `WebContentsView`): nada nativo por cima, então não precisa de preload nem de outra página. Divide o espaço com os painéis laterais e o de IA (um por vez, controlado no main).
- A UI salva 400 ms depois da última tecla (e ao sair da caixa ou trocar de site), sempre dizendo o site: trocar de aba no meio não grava a nota no site errado.

### D21: Cartão e endereço do Bitwarden
- O cofre abre também os itens de cartão (tipo 3) e identidade (tipo 4). Na lista só ficam nome, bandeira, os 4 últimos dígitos e um resumo (nome, cidade/UF); número, código e o resto do endereço são decifrados na hora de preencher ou copiar, como as senhas.
- Preencher só por escolha do usuário (menu da chave ou do botão direito) e só no frame principal da aba ativa; cartão só em página https (ou do próprio computador). Quadros de pagamento de outro site (iframes) não são preenchidos: para eles há "Copiar número/código" (a área de transferência é limpa depois, como a senha).
- A página é lida por `src/preload/wallet-fill.ts` (puro): `autocomplete` padrão primeiro, depois nome/id/rótulo/placeholder em português e inglês; campos de login, busca e senha ficam de fora; o que já foi digitado não é trocado.

### D22: Modo foco
- Regras puras em `src/main/focus.ts` (lista, horário inclusive passando da meia-noite, estado). Guardado no kv: `focus.settings` (JSON), `focus.until` (ligado na mão; "inf" = até desligar) e `focus.skip` (horário desligado até o fim da faixa). Sobrevive a reiniciar o app.
- O bloqueio é um módulo do pipeline de rede, o primeiro: navegação principal de uma aba para site da lista é cancelada (o site nem é pedido) e a aba carrega o aviso (`apollo://error/?kind=focus`), mantendo o endereço do site. Painéis laterais não entram.
- A página de aviso não tem poder nenhum: liberar e desligar ficam na barra do Apollo (comandos da UI). Ao ligar (na mão ou pelo horário, conferido a cada 20 s), as abas abertas em sites bloqueados recarregam e caem no aviso.

### D23: Leitura em voz alta (Piper)
- Voz neural local, sem a voz do sistema: o fonemizador do Piper (`piper_phonemize`, espeak-ng compilado em WASM, do pacote `@diffusionstudio/piper-wasm`) transforma o texto em fonemas e o modelo da voz (ONNX) roda no `onnxruntime-web` (WASM, até 4 threads). Tudo num `worker_thread` do main (`src/main/tts/`), encerrado após 3 min parado (a voz ocupa ~300 MB carregada). Sem binário nativo: o mesmo app em todo sistema.
- Vai no app só o código (`build/tts/`, fora do asar: o JS do fonemizador e os `.wasm`, ~16 MB). Os dados são baixados na primeira leitura e conferidos pelo SHA-256 da lista em `src/main/tts/voices.ts`: os dados do espeak-ng (18 MB, uma vez) e a voz do idioma (~63 MB; Hugging Face `rhasspy/piper-voices` numa revisão fixa). Uma voz por idioma (pt-BR, inglês, espanhol), escolhidas por licença livre (CC0 / domínio público). O espeak-ng é GPL-3.0, compatível com a licença do Apollo.
- O texto vem do script do modo leitura (`text()`): a seleção, senão o artigo (Readability) em parágrafos, senão o texto visível. É dividido em trechos curtos (`sentences.ts`); `SpeechReader` (puro) sintetiza o atual e os dois seguintes, e manda cada áudio (PCM) à UI, que toca com Web Audio e avisa quando acabou. Pausar é a UI suspender o áudio; a velocidade muda o `length_scale` dos próximos trechos.
- Uma leitura por vez. Para ao fechar a aba lida ou navegar para outra página nela; continua ao trocar de aba (a barra oferece "Ir para a aba"). O texto nunca sai do computador.

### D24: Assistentes por assinatura no painel de IA
- Claude, ChatGPT e Gemini são o **site oficial** numa `WebContentsView` com a sessão do workspace (mesma configuração dos painéis laterais: atalhos, menu de contexto, pop-ups de login com a mesma sessão, compatibilidade do login do Google). Não há API não oficial nem uso do login fora do site: a assinatura vale porque é o próprio site, e os termos de uso continuam respeitados.
- Uma vista por workspace e assistente (`src/main/ai/feature.ts`), viva ao trocar de assistente; fecha ao tirar o assistente da lista ou excluir o workspace. A barra (duas linhas de `AI_BAR_ROW`; uma só na "Chave de API") é desenhada pela UI em `#panel-area`, e a vista fica embaixo dela.
- "Página", "Trecho", "Captura" e "Levar para…" focam o campo de mensagem num mundo isolado (seletores por site em `src/main/ai/sites.ts`; sem eles, o campo editável visível mais embaixo) e colam com `webContents.paste()`, como um Ctrl+V: os editores dos sites tratam colagem melhor que digitação simulada, e imagem só entra assim. O texto que a pessoa tinha na área de transferência volta depois. **Nunca envia.** Sem achar o campo (não logado, site mudou), o conteúdo fica na área de transferência e a barra avisa.

## Roadmap

0. ✅ Validação técnica ([phase-0.md](phase-0.md))
1. ✅ Base: TypeScript, WebContentsView, SQLite, pipeline de rede, permissões, fuses
2. ✅ Sessão e abas: restauração, grupos, hibernação, monitor de memória
3. ✅ Privacidade: bloqueador em camadas, cookies de terceiros, DoH, limpeza de URL, workspace temporário
4. ✅ Bitwarden nativo
5. ✅ Módulos, painéis laterais, paleta de comandos
6. ✅ Navegador completo: favoritos com pastas, histórico, downloads, localizar, zoom por site, menu de contexto, imprimir, tela cheia, compartilhar tela, tela dividida, modo leitura, vídeo flutuante, notificações, navegador padrão, aviso de versão nova
7. ✅ Código aberto (GPL-3.0), releases no próprio repositório, proteções e revisão de PRs

### Próximos

- Importar do Opera/Chrome: favoritos (com pastas) e histórico.
- Painéis com câmera e microfone (barra de permissão também nos painéis).
- Notificações enviadas pelo *service worker* do site (WhatsApp, Teams): clicar levar à aba.
- Para contribuições: modelos de issue/PR, Dependabot, CodeQL; interface também em inglês.
- Windows: testes de integração no CI, instalador assinado (custo: ~US$ 10/mês), DRM (VMP do castLabs, conta gratuita).

### Backlog (com data)

- **AUR** (`apollo-browser-bin`): pacote pronto em `packaging/aur/` e job de publicação no workflow `Release`. Falta a configuração da conta e do secret `AUR_SSH_PRIVATE_KEY` (ver [RELEASING.md](RELEASING.md)) — o cadastro no AUR estava temporariamente fechado em novembro de 2026; retomar quando reabrir.
- **App para Android (APK)** (em andamento, `android/`; decidido em 2026-12-28: só Android, primeiro "continuar do PC" e depois as funções do computador uma a uma). Etapa 1 pronta: navegador com workspaces, abas, aba anônima e uBlock Origin ([android/README.md](../android/README.md)). Plano original: o Electron não roda no Android, então seria um app à parte, em Kotlin com GeckoView (workspaces com cookies separados por contexto, uBlock Origin como extensão, DRM do próprio Android). Conversa com o Apollo do computador pela sincronização (mesmo formato): workspaces, favoritos e abas abertas. Do código atual, aproveita só as regras puras (ordem das abas, listas de bloqueio) e o formato da sincronização. Bitwarden pelo preenchimento automático do Android. Decidir antes o foco: continuar no celular o que está no computador, navegador completo, ou os dois.
- **Sincronização com ID de aplicativo oficial** (janeiro de 2027): registrar um domínio, publicar a política de privacidade, cadastrar o app no Google (escopo `drive.appdata`, não sensível: sem auditoria paga) e na Microsoft (verificação de publicador, gratuita), e embutir os IDs para ninguém precisar criar o próprio. Junto: envio condicional (evitar perda quando dois computadores enviam ao mesmo tempo).
