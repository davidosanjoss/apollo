# Versões e branches

## Repositórios

| Repositório | Visibilidade | Conteúdo |
|---|---|---|
| `davidosanjoss/apollo` | público | Código, branches, CI e as Releases (instaladores e manifestos de atualização) |

## Branches

| Branch | Papel |
|---|---|
| `main` | Só versões **estáveis**. Cada commit na `main` corresponde a uma versão com tag. |
| `dev` | Desenvolvimento. Todo trabalho entra aqui (direto ou via branches `feat/*`, `fix/*`). |

O CI roda em todo push na `dev` e em PRs para a `dev` (Linux) e em PRs para a `main` (Linux e Windows). Os testes de integração rodam em 3 partes paralelas e a compatibilidade com o Bitwarden num trabalho próprio; as checagens `build (ubuntu-latest)` e `build (windows-latest)` (tipos, unitários e build) só passam se esses também passaram. PRs de quem contribui pela primeira vez esperam a aprovação de um mantenedor para rodar.

## Versionamento

[SemVer](https://semver.org/lang/pt-BR/): `MAJOR.MINOR.PATCH`.

- Enquanto estiver em `0.x`, o MINOR sobe a cada fase/funcionalidade grande e o PATCH a cada correção.
- `1.0.0` = pronto para uso diário.

## Lançar uma versão estável

1. Na `dev`, com tudo commitado: `npm run release -- 1.3.0` (ver `scripts/release.mjs`). Ele mede o desempenho com `npm run bench` (build de produção, ver `benchmarks/README.md`) e para se alguma medida ficou mais de 10% mais lenta (investigue; `--force` lança mesmo assim, explique no CHANGELOG). Depois move "Não lançado" para a versão no `CHANGELOG.md`, com a tabela do benchmark em `### Desempenho`, sobe a versão, roda o `npm run check` e commita (`chore: release v1.3.0`). Não envia nada.
2. Enviar a dev: `git push origin dev`.
3. Abrir PR `dev → main` e fazer o merge depois que o CI passar: `gh pr merge <n> --merge --admin` (o `--admin` dispensa só a aprovação do mantenedor, que é você; o CI continua obrigatório).
4. Criar a tag **na main**:
   ```bash
   git checkout main && git pull
   git tag v0.2.0 && git push origin v0.2.0
   ```
5. O workflow `Release` valida (tag na main e igual ao `package.json`), roda checagem de tipos e **todos os testes** (unitários em Linux, Windows e macOS, integração no Linux) — se algo falhar, nada é publicado —, gera AppImage, tar.gz, instalador `.exe`, zip, `.dmg` e zip do Mac (arm64 e x64), sobe tudo como **rascunho** nas Releases deste repositório, junta o APK do Android (`apollo-<versão>-android-arm64.apk`, ver [App Android](#app-android)) e só publica quando Linux, Windows, macOS e Android terminaram, com as notas do CHANGELOG.
6. Sincronizar: `git checkout dev && git merge main`.

## Atualização automática

O app consulta as Releases deste repositório (API pública do GitHub, sem dados do usuário) 15 s depois de abrir e a cada 6 h, em **qualquer** instalação empacotada. Se houver versão nova, mostra uma janela com as notas da versão (a seção do CHANGELOG publicada na release) e **Baixar e instalar** (AppImage/Windows) ou **Abrir a página de download** (zip/tar.gz), **Depois** e **Pular esta versão**. Na primeira abertura depois de atualizar, mostra as novidades uma vez. Configurações → Sobre tem **Verificar atualizações**. A API do GitHub sem login aceita 60 consultas por hora por endereço de internet (somando tudo o que sai dele); esgotada ou fora do ar, a versão vem do `latest.yml` da última release (`releases/latest/download/latest.yml`) e as notas da seção da versão no `CHANGELOG.md` da tag, o mesmo texto que o workflow publica. Nada é baixado nem instalado sem aceitar. O download é conferido pelo hash SHA-512 do manifesto (`latest.yml` / `latest-linux.yml`).

- Atualiza sozinho: instalador `.exe` (Windows) e **AppImage** (Linux).
- `zip` e `tar.gz`: atualização manual.
- macOS: atualização manual (o aviso abre a página de download). O Squirrel.Mac só instala apps assinados com certificado da Apple; com a assinatura, `canAutoUpdate` em `src/main/updater.ts` pode passar a valer também no Mac.
- Em desenvolvimento (`npm start`) o atualizador e o aviso ficam desligados (os testes usam `APOLLO_UPDATES_API` com uma API falsa).

## App Android

O app (`android/`) sai na mesma tag e com a mesma versão do computador: o Gradle lê a versão do `package.json` (`versionCode` = MAJOR×10000 + MINOR×100 + PATCH, então 1.4.0 vira 10400). O job `android` do workflow `Release` roda os testes, gera o APK de lançamento assinado com a chave do app e o anexa à release (rascunho) como `apollo-<versão>-android-arm64.apk`.

- **Atualização:** o app consulta a última release ao abrir (no máximo a cada 6 h) e em Configurações → Sobre → Verificar atualizações. Se houver versão nova com o APK, mostra as notas com **Baixar e instalar**, **Depois** e **Pular esta versão**. O download é conferido pelo SHA-256 que o GitHub publica para o arquivo (`digest` na API); diferente, é apagado. O Android pede para autorizar o Apollo a instalar atualizações (uma vez) e confirma cada instalação; ele recusa um APK assinado por outra chave.
- **Builds de depuração** (`adb install` do `assembleDebug`) não procuram atualização: a chave é a de depuração da máquina e o APK do lançamento não instala por cima. Para passar de um para o outro, desinstale uma vez (os dados do app vão junto; as abas voltam pela sincronização).
- **Chave do app:** um PKCS12 com o alias `apollo`, guardado fora do repositório, com cópia de segurança. No GitHub ficam os secrets `ANDROID_KEYSTORE_B64` (o arquivo em base64) e `ANDROID_KEYSTORE_PASSWORD`. Sem eles o job é pulado e a release sai sem o APK. **Se a chave se perder, quem já instalou não recebe mais atualizações** (só desinstalando e instalando o app com a chave nova).
- Para gerar o APK assinado na máquina: `APOLLO_KEYSTORE=<arquivo .p12> APOLLO_KEYSTORE_PASSWORD=<senha> ./gradlew :app:assembleRelease` (dentro de `android/`).

## Token de publicação

Não precisa de nenhum: o workflow publica com o `GITHUB_TOKEN` dele (permissão `contents: write` só nos jobs de build e publicação). Até a 0.7.0 as versões ficavam num repositório separado (`apollo-releases`, descontinuado); todas foram trazidas para cá.

## AUR (Arch, CachyOS, Manjaro…)

Pacote `apollo-browser-bin` (arquivos em `packaging/aur/`): instala o `tar.gz` da release em `/opt/apollo-browser`, com o comando `apollo-browser`, a entrada no menu e o ícone. O Apollo instalado assim sabe que quem atualiza é o gerenciador de pacotes (aviso de versão sem botão de download).

O job `aur` do workflow `Release` atualiza o pacote a cada versão (versão, hashes, `.SRCINFO`) se existir o secret `AUR_SSH_PRIVATE_KEY`. Configuração, uma vez:

1. Criar conta em <https://aur.archlinux.org/register>.
2. Gerar uma chave só para isso: `ssh-keygen -t ed25519 -f ~/.ssh/aur -C aur` (sem senha, para o workflow usar).
3. No AUR, *My Account → SSH Public Key*: colar o conteúdo de `~/.ssh/aur.pub`.
4. Salvar a chave privada como secret: `gh secret set AUR_SSH_PRIVATE_KEY -R davidosanjoss/apollo < ~/.ssh/aur`.

O primeiro envio cria o pacote no AUR (o workflow faz isso na próxima versão). Para publicar a versão atual na hora, à mão: clonar `ssh://aur@aur.archlinux.org/apollo-browser-bin.git` e rodar `packaging/aur/publish.sh <versão> <pasta do clone>` (com a chave em `~/.ssh/config` para `aur.archlinux.org`).

## DRM no Windows e no macOS (opcional)

Para Netflix/Prime funcionarem no Windows e no macOS, o build precisa de assinatura VMP do castLabs (os mesmos secrets servem aos dois):

1. Criar conta gratuita: `pip install castlabs-evs && python -m castlabs_evs.account signup`
2. Adicionar os secrets `EVS_ACCOUNT_NAME` e `EVS_PASSWD` no repositório do GitHub.

Sem isso, o build sai normalmente, só sem a assinatura.

## Assinatura de código no Windows (opcional)

Sem ela, o Windows avisa "editor desconhecido" ao instalar. Opções para pessoa física no
Brasil: SignPath Foundation (grátis para código aberto, o editor aparece como "SignPath
Foundation") ou Certum Open Source Code Signing na nuvem (anual, o editor é o seu nome).
Azure Trusted Signing não aceita pessoa física fora de EUA/Canadá.

A ordem das assinaturas já está pronta: fuses (`after-pack`) → assinatura de código
(electron-builder) → VMP do castLabs, refeita em `scripts/after-sign.cjs` (a assinatura de
código altera o .exe e invalidaria a VMP). O `afterSign` só roda quando houve assinatura de
código; sem certificado, a VMP do `after-pack` vale. Falta só configurar o certificado no
workflow de release.

## macOS: assinatura e notarização (opcional)

Hoje o app do Mac sai com assinatura **ad-hoc** (`"identity": "-"`): roda em Apple Silicon, mas
o Gatekeeper recusa a primeira abertura até o usuário rodar `xattr -cr /Applications/Apollo.app`.
Para abrir sem aviso é preciso a conta Apple Developer (US$ 99/ano): certificado *Developer ID
Application* e notarização. No workflow, isso é trocar `identity` pelo certificado (secrets
`CSC_LINK`/`CSC_KEY_PASSWORD`), ligar `hardenedRuntime` com as entitlements do Electron e
passar `APPLE_ID`/`APPLE_APP_SPECIFIC_PASSWORD`/`APPLE_TEAM_ID` para o electron-builder notarizar.

No Mac a ordem é outra: fuses e VMP no `after-pack`, **depois** a assinatura de código (o
castLabs pede a VMP antes do `codesign`); o `after-sign` não refaz a VMP no Mac.

A checagem `build (macos-latest)` do CI ainda não é obrigatória na proteção da `main`.

## Proteções

| Repositório | Proteção |
|---|---|
| `apollo` | `main`: só por PR com o CI verde (Linux e Windows), sem force-push, sem apagar, vale para admins. `dev`: sem force-push, sem apagar. Tags `v*`: imutáveis (não podem ser apagadas nem movidas). **Todo PR para `dev` ou `main` precisa da aprovação do mantenedor** (`.github/CODEOWNERS`); só o administrador dispensa isso (push direto na `dev`, merge do lançamento). Só o mantenedor tem acesso de escrita: contribuições vêm de forks. PRs de quem contribui pela primeira vez esperam aprovação para rodar o CI. |
