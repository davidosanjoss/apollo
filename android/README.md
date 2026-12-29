# Apollo para Android

App à parte do Apollo do computador (o Electron não roda no Android), em Kotlin com o
[GeckoView](https://mozilla.github.io/geckoview/) — o motor do Firefox embutido no app.

## Funcionalidades

Marcadas conforme ficam prontas (testadas no emulador e com testes na JVM onde há regra).

**Etapa 1: navegador**
- [x] Barra de endereço com a mesma regra do computador (casos em `tests/fixtures/address-cases.json`)
- [x] Workspaces com logins, cookies e abas separados (um contexto do GeckoView por workspace)
- [x] Abas: nova, fechar, trocar; só 6 páginas carregadas ao mesmo tempo (as outras hibernam)
- [x] Aba anônima no espaço Anônimo, que some ao fechar a última
- [x] uBlock Origin, instalado na primeira abertura
- [x] Navegador padrão: links de outros apps abrem numa aba
- [x] Abas e workspaces salvos no aparelho (nada do Anônimo)

**Etapa 2: o que uma página precisa**
- [x] Caixas das páginas: alerta, confirmação, texto, seleção (`<select>`), data e hora, cor, login HTTP, sair da página, reenviar formulário
- [x] Enviar arquivos (escolher no aparelho; a câmera direta pelo atributo `capture` fica para depois)
- [x] Permissões por site e workspace: localização, câmera, microfone, notificações (com "lembrar")
- [x] DRM (Widevine) liberado, como no computador
- [x] Toque longo em link e imagem: abrir em nova aba, em segundo plano, em aba anônima, copiar, compartilhar, baixar
- [x] Downloads: salvos em Downloads (com os cookies do workspace), lista e abrir
- [x] Localizar na página
- [x] Compartilhar a página; "versão para computador" por aba
- [x] Notificações dos sites (WhatsApp Web etc.) como notificações do Android
- [x] Senhas: o Bitwarden embutido (etapa 6), sem depender do app do Bitwarden

**Etapa 3: privacidade e configurações**
- [x] Proteção contra rastreamento estrita, cookies de terceiros isolados, limpeza de URL, GPC, impressão digital
- [x] Só HTTPS (com aviso para abrir mesmo assim; o site liberado fica nas configurações, no Anônimo só até fechar o app)
- [x] DNS criptografado (Cloudflare, ou o endereço do seu Gateway)
- [x] Tela de configurações (privacidade, DNS, tema, cache, permissões); apagar dados de um workspace fica em Workspaces… (toque e segure)
- [x] Tema escuro (interface e páginas), páginas de erro em português, idioma das páginas = o do aparelho

**Etapa 4: favoritos e histórico**
- [x] Favoritos com pastas, por workspace (mesmo registro da sincronização do computador)
- [x] Histórico por workspace (nunca no Anônimo), pesquisável, apagar; pode ser desligado
- [x] Sugestões na barra: histórico, favoritos, abas abertas e pesquisas do Google, e completar o endereço (casos em `tests/fixtures/suggest-cases.json`, os mesmos do computador)

**Etapa 5: sincronização com o computador**
- [x] Mesma cifra do computador (scrypt + AES-256-GCM), testada com arquivos gerados pelo computador (`tests/fixtures/sync-crypto.json`) e nos dois sentidos
- [x] Mesma mesclagem do computador (casos compartilhados em `tests/fixtures/sync-merge-cases.json`)
- [x] Entrar no Google Drive ou no OneDrive (mesmo ID de aplicativo do computador; login no navegador do sistema, que volta para 127.0.0.1; conexão cifrada pelo Keystore)
- [x] Workspaces (nome, cor, ordem) e favoritos sincronizados; o resto do arquivo (painéis, personalizações, preferências e campos do computador) passa intacto
- [x] Abas abertas de cada aparelho: menu → Abas de outros aparelhos no celular; no computador, no topo do Histórico (precisa do Apollo 1.4 no computador)

**Etapa 6: o resto do computador**
- [x] Grupos de abas (nome, cor, recolher; tocar e segurar na lista de abas)
- [x] Traduzir página (tradução local do Firefox: o texto não sai do celular; o modelo do idioma é baixado na primeira vez)
- [x] Ler depois, por workspace
- [x] Notas por site, por workspace (aviso ao entrar num site com nota)
- [x] Visual do computador: cores e ícones do Apollo, barra de baixo (voltar, avançar, recarregar, abas) que some ao rolar, abas em grade com miniaturas, menu e folhas de proteção e permissões por site, workspaces na gaveta da esquerda
- [x] Bitwarden como no computador: conectar com a chave de API + senha mestra (bitwarden.com, .eu ou servidor próprio), desbloquear sem internet pela cópia cifrada pelo Keystore, bloquear sozinho depois de um tempo parado; a chave na barra mostra os logins do site (preencher, copiar, código de verificação), busca no cofre e gera senha forte; depois de entrar num site, oferece salvar ou atualizar a senha. Mesma criptografia do computador (PBKDF2/Argon2id, AES-CBC+HMAC, RSA das organizações), testada com casos gerados pelo código do computador (`tests/fixtures/vault-cases.json`). O que roda na página é o mesmo código do computador (`src/preload`), empacotado em `android/app/src/main/assets/vault/` por `node scripts/build-android-vault.mjs`
- [x] Passkeys do Bitwarden, como no computador: entrar e criar (GitHub, Google…) com as passkeys do cofre; o script da página é o mesmo do computador e roda no mundo da página (passa pela CSP dos sites); sem Bitwarden conectado, fica o método do Android
- [ ] Bitwarden: cartões e identidades (no computador já tem)

## Compilar

Precisa do JDK 17 e do Android SDK com a plataforma 37.2 (`sdkmanager "platforms;android-37.2"`).
O caminho do SDK vai em `android/local.properties` (`sdk.dir=...`, fora do git) ou em `ANDROID_HOME`.

```sh
cd android
./gradlew :app:testDebugUnitTest   # testes (JVM, sem aparelho)
./gradlew :app:assembleDebug       # APKs em app/build/outputs/apk/debug/ (arm64 e x86_64)
```

Instalar no celular (com depuração USB ligada): `adb install -r app/build/outputs/apk/debug/app-arm64-v8a-debug.apk`.

Versões: o app sai junto com o computador, na mesma release do GitHub (`apollo-<versão>-android-arm64.apk`), e se atualiza sozinho por ela. Ver [App Android em docs/RELEASING.md](../docs/RELEASING.md#app-android).

## Organização

- `BrowserModel.kt`: workspaces e abas, sem Android (testado na JVM).
- `Address.kt`: barra de endereço.
- `MainActivity.kt`: a tela (GeckoView, barra de cima, listas de abas e workspaces).
- `ApolloApp.kt`: o `GeckoRuntime` único do processo e o uBlock Origin.
