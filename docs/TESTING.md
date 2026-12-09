# Testes

| Comando | O que roda | Tempo |
|---|---|---|
| `npm test` | Unitários (`tests/unit`): Node puro, sem abrir o Electron | ~1 s |
| `npm run test:watch` | Unitários em modo observação | — |
| `npm run test:e2e` | Integração (`tests/e2e`): compila e abre o Apollo de verdade | ~1 min |
| `npm run test:interop` | Compatibilidade com o Bitwarden real (`tests/interop`): Vaultwarden em Docker + CLI oficial | ~1 min |
| `npm run typecheck` | Tipos de `src/` e `tests/` | — |

O CI roda tipos + unitários em todo push na `dev` e em PRs (Linux e Windows), e os de integração no Linux com tela virtual e chaveiro do sistema (`scripts/ci-e2e.sh`: xvfb + gnome-keyring, necessário para os cookies de sessão). O release também roda os unitários antes de gerar os instaladores.

## Regra: todo bug ganha um teste de regressão

Ao encontrar um bug:

1. Escrever primeiro o teste que **reproduz** o bug e ver ele **falhar**.
2. Corrigir o código e ver o teste passar.
3. Marcar o teste com um comentário `// Regressão: <o que acontecia>`, para ninguém removê-lo achando que é redundante.
4. Registrar a correção no `CHANGELOG.md` em "Corrigido".

Teste unitário quando a lógica dá para isolar; integração quando o bug depende do app real (cliques, foco, sessões, reinício).

## Compatibilidade com o Bitwarden (`tests/interop`)

Testar a criptografia só contra ela mesma seria circular (um erro consistente passaria). Por isso:

1. Sobe um **Vaultwarden** descartável (Docker, com HTTPS autoassinado — o CLI oficial recusa http).
2. Cria a conta com a **criptografia do Apollo** e confere que o **CLI oficial do Bitwarden** (`@bitwarden/cli`, versão fixa, instalado em `.cache/bw-cli`) consegue entrar e desbloquear.
3. O CLI oficial cria itens (inclusive de **organização**, que passam por RSA) e o Apollo entra pela **chave de API**, sincroniza e decifra.

Cobre PBKDF2 e Argon2id. Precisa de `docker` e `openssl`; roda no CI (Linux).

## Unitários (`tests/unit`)

- O módulo `electron` é trocado por um stub (`tests/stubs/electron.ts`) — ver `vitest.config.ts`.
- Banco: `memoryStore()` em `tests/helpers.ts` cria um `Store` com SQLite em memória já migrado.
- Sessões do Electron (permissões, webRequest) são falsificadas capturando os handlers registrados.
- Código da UI que mexe no DOM usa `// @vitest-environment happy-dom` no topo do arquivo.
- Para algo ser testável sem Electron, a lógica pura fica em módulo próprio (ex.: `src/main/shortcuts.ts`, `src/shared/url.ts`, `src/renderer/reconcile.ts`).

## Integração (`tests/e2e`)

`tests/e2e/harness.ts`:

- `startSite()` — servidor HTTP local com páginas de teste (`/page?title=`, `/headers`, `/set-cookie?v=`, `/cookie`). Nada depende da internet.
- `Apollo.launch(perfil)` — abre o app num perfil temporário (`tempProfile()`), controlado via Chrome DevTools Protocol.
  - `app.send(cmd)` envia comandos como a UI enviaria; `app.state()` / `app.until(pred)` leem o estado.
  - `app.ui.mouseClick(seletor)` faz um clique real do mouse na interface.
  - `app.page(prefixoUrl)` conecta numa aba para executar JS dentro do site.
  - `app.quit()` fecha como o usuário fecharia (grava cookies e banco), para testar reinícios.
- Teclas injetadas via CDP **não** passam pelo `before-input-event` do Electron: atalhos são testados no unitário (`shortcutFor`) e a ação, pelo comando equivalente (`app.send`).

No Linux os testes de integração rodam **sem abrir janelas** (`--ozone-platform=headless`: o Chromium desenha em memória), então dá para continuar usando o computador enquanto rodam.

Eles também não mexem no resto do computador (Linux, fora do CI; `tests/e2e/global-setup.ts`):

- **Sem som**: o áudio vai para uma saída falsa (`--disable-audio-output`). O Apollo continua vendo que a aba toca. `APOLLO_E2E_SOUND=1` deixa o som sair.
- **D-Bus só dos testes**, sem serviços que sobem sozinhos e sem acesso à tela (`WAYLAND_DISPLAY`/`DISPLAY` apagados): as notificações e o seletor de compartilhar a tela não aparecem, nada é carregado no KWin e nada é gravado no chaveiro (KWallet). Os segredos ficam numa caixa de teste com chave fixa (`APOLLO_TEST_SECRET_BOX`). O CI continua usando um chaveiro de verdade (`scripts/ci-e2e.sh`).
- `APOLLO_E2E_SHOW=1` usa a sessão de verdade (janelas, notificações e KWin), para depurar.

- `APOLLO_E2E_SHOW=1 npm run test:e2e` mostra as janelas (útil para depurar).
- `APOLLO_E2E_LOG=1 npm run test:e2e` mostra o log do Electron.
- Os arquivos rodam em paralelo (um terço dos núcleos, até 4; no CI, um por vez): com 12 núcleos, a bateria inteira leva ~1,5 min em vez de 4. Com mais de 4 ao mesmo tempo, testes que dependem de tempo começavam a falhar de vez em quando. `APOLLO_E2E_WORKERS=1` volta a rodar um por vez, para investigar um teste instável; `APOLLO_E2E_WORKERS=N` escolhe quantos.
- Opcionais, com internet (baixam modelos de verdade): `APOLLO_E2E_REAL_TRANSLATE=1` (tradução, ~22 MB) e `APOLLO_E2E_REAL_TTS=1` (leitura em voz alta, ~81 MB; com `APOLLO_E2E_VOICES_DIR=<pasta>` usa arquivos já baixados em vez de baixar).

### Variáveis só para testes

Lidas pelo app apenas para tornar cenários de tempo determinísticos (sem efeito se ausentes):

| Variável | Efeito |
|---|---|
| `APOLLO_TEST_SESSION_RESTORE_DELAY_MS` | Atrasa a restauração dos cookies de sessão (simula chaveiro lento) |
| `APOLLO_TEST_MINUTE_MS` | Duração de um "minuto" da hibernação |
| `APOLLO_TEST_HIBERNATION_TICK_MS` | Intervalo da verificação de hibernação |
| `APOLLO_TEST_FILTERS_ADS` / `_TRACKING` | Listas de bloqueio de teste (texto) no lugar das reais; desliga a atualização semanal. Use `testFilters(dir)` |
| `APOLLO_AI_BASE_ANTHROPIC` / `_OPENAI` / `_GEMINI` | Endereço das APIs de IA (servidor falso de `tests/fixtures/ai-server.ts`; use `aiEnv(servidor)`) |
| `APOLLO_TEST_FAKE_TRANSLATE` | Tradutor falso ("[pt] texto"), sem baixar modelos |
| `APOLLO_TEST_FAKE_TTS` | Voz falsa (um tom curto por trecho), sem baixar vozes |
| `APOLLO_TEST_AI_SITES` | Endereço dos sites dos assistentes do painel de IA (JSON `{ "claude": "…" }`). O harness já põe páginas em branco; `ai-sites.test.ts` usa o site falso `/fake-ai` |

Passe com `Apollo.launch(perfil, { VAR: 'valor' })`.

## Desempenho (`bench/`)

`npm run bench` mede o Apollo de verdade (abrir, memória, carregar página, trocar de aba…) e compara com a última medição na mesma máquina. Não roda no `npm run check` nem no CI (o tempo de uma máquina compartilhada varia demais); roda antes de cada versão. Detalhes em `benchmarks/README.md`.
