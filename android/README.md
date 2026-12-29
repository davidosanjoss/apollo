# Apollo para Android

App à parte do Apollo do computador (o Electron não roda no Android), em Kotlin com o
[GeckoView](https://mozilla.github.io/geckoview/) — o motor do Firefox embutido no app.

## O que já tem (etapa 1)

- Barra de endereço com a mesma regra do computador (pesquisa no Google ou endereço); os
  casos de teste são os mesmos (`tests/fixtures/address-cases.json`).
- Workspaces: cada um com seus logins, cookies e abas (um contexto do GeckoView por workspace).
- Abas: nova, fechar, trocar; as menos usadas hibernam (só 6 páginas carregadas ao mesmo tempo).
- Aba anônima: no espaço Anônimo (modo privado do GeckoView), que some ao fechar a última aba.
- uBlock Origin, instalado do site de extensões da Mozilla na primeira abertura.
- Pode ser o navegador padrão: links de outros apps abrem numa aba.
- Abas e workspaces salvos no aparelho (nada do espaço Anônimo).

Próximas etapas: sincronização com o computador (workspaces, favoritos e abas abertas) e,
depois, as funções do computador uma a uma. Ver o Roadmap em `docs/ARCHITECTURE.md`.

## Compilar

Precisa do JDK 17 e do Android SDK com a plataforma 37.2 (`sdkmanager "platforms;android-37.2"`).
O caminho do SDK vai em `android/local.properties` (`sdk.dir=...`, fora do git) ou em `ANDROID_HOME`.

```sh
cd android
./gradlew :app:testDebugUnitTest   # testes (JVM, sem aparelho)
./gradlew :app:assembleDebug       # APKs em app/build/outputs/apk/debug/ (arm64 e x86_64)
```

Instalar no celular (com depuração USB ligada): `adb install -r app/build/outputs/apk/debug/app-arm64-v8a-debug.apk`.

## Organização

- `BrowserModel.kt`: workspaces e abas, sem Android (testado na JVM).
- `Address.kt`: barra de endereço.
- `MainActivity.kt`: a tela (GeckoView, barra de cima, listas de abas e workspaces).
- `ApolloApp.kt`: o `GeckoRuntime` único do processo e o uBlock Origin.
