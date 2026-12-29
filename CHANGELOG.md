# Changelog

Formato baseado em [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/). Versões seguem [SemVer](https://semver.org/lang/pt-BR/).

## [Não lançado]

## [1.4.0] - 2026-12-29

### Mudado
- Ícone novo: um sol nascendo sobre o horizonte, em fundo creme, que continua legível nos tamanhos pequenos (barra de tarefas, abas). O app Android usa o mesmo desenho como ícone adaptativo, com versão monocromática para os ícones temáticos.

### Adicionado
- App Android nas versões: cada versão do Apollo traz também o APK do celular (`apollo-<versão>-android-arm64.apk`), com a mesma versão do computador. O app avisa quando há versão nova (ao abrir, no máximo a cada 6 h, ou em Configurações → Sobre → Verificar atualizações), mostra as novidades e baixa e instala com sua confirmação; o arquivo é conferido pelo hash publicado no GitHub antes de instalar.
- Abas de outros aparelhos: com a sincronização ligada, o Histórico (Ctrl+H) mostra no topo as abas abertas nos outros computadores e no celular (app Android), com a hora da última sincronização de cada um. Clique abre numa aba nova. As abas deste computador vão junto em cada sincronização (as do espaço Anônimo, nunca). Computadores com versão anterior continuam sincronizando normalmente, só não mostram a lista.

### Desempenho

2026-12-29 · Electron 45.2.1+wvcus · 11th Gen Intel(R) Core(TM) i5-11400F @ 2.60GHz, 12 núcleos, 31 GB · linux 7.3.9-1-cachyos · mediana de 5+ medidas
Comparado com v1.3.0 (f66c1bd, 2026-12-28) na mesma máquina.

| Medida | Resultado | Antes | Diferença |
|---|---:|---:|---:|
| Abrir o Apollo (perfil novo) | 396.3 ms | 390.3 ms | +6 ms (+2%) |
| Memória parado, logo depois de abrir | 575.4 MB | 577.3 MB | -1.9 MB (0%) |
| Reabrir com 5 abas salvas | 394.9 ms | 384.3 ms | +10.6 ms (+3%) |
| Carregar página pesada (até o load) | 79 ms | 78.3 ms | +0.7 ms (+1%) |
| Carregar página pesada (DOM pronto) | 32.3 ms | 30.2 ms | +2.1 ms (+7%) |
| JavaScript na página (laço fixo) | 11.9 ms | 11.8 ms | +0.1 ms (+1%) |
| Canvas na página (desenhar e ler 60×) | 126.2 ms | 124.8 ms | +1.4 ms (+1%) |
| Abrir nova aba | 2.7 ms | 2.6 ms | +0.1 ms (+4%) |
| Trocar de aba | 2.6 ms | 2.5 ms | +0.1 ms (+4%) |
| Abrir uma janela (workspace) sobre a página | 13.6 ms | 13.4 ms | +0.2 ms (+1%) |
| Memória com 10 abas pesadas abertas | 2324 MB | 2343.7 MB | -19.7 MB (-1%) |

Nenhuma medida ficou mais de 10% pior.

## [1.3.0] - 2026-12-28

### Adicionado
- Abas anônimas: Ctrl+Shift+N, "Nova aba anônima" no Ctrl+K ou "Abrir link em aba anônima" no botão direito de um link. Elas ficam no espaço Anônimo da barra lateral, que só aparece enquanto houver aba anônima aberta. Todas as abas anônimas dividem uma sessão só na memória, separada dos workspaces: nada vai para o histórico, a sincronização ou o disco. Ao fechar a última aba anônima, logins, cookies e cache somem, e o Apollo volta ao workspace de antes. Os downloads continuam salvos na pasta normal.

### Desempenho

2026-12-28 · Electron 45.2.1+wvcus · 11th Gen Intel(R) Core(TM) i5-11400F @ 2.60GHz, 12 núcleos, 31 GB · linux 7.3.9-1-cachyos · mediana de 5+ medidas
Comparado com v1.2.5 (e3e4d48, 2026-12-14) na mesma máquina.

| Medida | Resultado | Antes | Diferença |
|---|---:|---:|---:|
| Abrir o Apollo (perfil novo) | 390.3 ms | 399.2 ms | -8.9 ms (-2%) |
| Memória parado, logo depois de abrir | 577.3 MB | 572.7 MB | +4.6 MB (+1%) |
| Reabrir com 5 abas salvas | 384.3 ms | 391.5 ms | -7.2 ms (-2%) |
| Carregar página pesada (até o load) | 78.3 ms | 82.5 ms | -4.2 ms (-5%) |
| Carregar página pesada (DOM pronto) | 30.2 ms | 32.9 ms | -2.7 ms (-8%) |
| JavaScript na página (laço fixo) | 11.8 ms | 12 ms | -0.2 ms (-2%) |
| Canvas na página (desenhar e ler 60×) | 124.8 ms | 127.9 ms | -3.1 ms (-2%) |
| Abrir nova aba | 2.6 ms | 2.6 ms | +0 ms (+0%) |
| Trocar de aba | 2.5 ms | 2.7 ms | -0.2 ms (-7%) |
| Abrir uma janela (workspace) sobre a página | 13.4 ms | 14.4 ms | -1 ms (-7%) |
| Memória com 10 abas pesadas abertas | 2343.7 MB | 2178.7 MB | +165 MB (+8%) |

Nenhuma medida ficou mais de 10% pior.

## [1.2.5] - 2026-12-14

### Corrigido
- Passkeys no GitHub: criar uma passkey dava "Passkey registration failed" e entrar com as passkeys do Bitwarden também falhava. O GitHub ajusta a credencial que o navegador devolve, e a do Apollo não deixava.
- Tradução de páginas no Windows: o motor não abria (erro ENOENT em "C:\C:\...\bergamot-translator-worker.wasm") por causa do caminho do arquivo montado pelo pacote do tradutor.

### Desempenho

2026-12-14 · Electron 45.2.1+wvcus · 11th Gen Intel(R) Core(TM) i5-11400F @ 2.60GHz, 12 núcleos, 31 GB · linux 7.3.6-1-cachyos · mediana de 5+ medidas
Comparado com v1.2.4 (ed2b5a8, 2026-12-14) na mesma máquina.

| Medida | Resultado | Antes | Diferença |
|---|---:|---:|---:|
| Abrir o Apollo (perfil novo) | 399.2 ms | 399 ms | +0.2 ms (+0%) |
| Memória parado, logo depois de abrir | 572.7 MB | 574.5 MB | -1.8 MB (0%) |
| Reabrir com 5 abas salvas | 391.5 ms | 398.2 ms | -6.7 ms (-2%) |
| Carregar página pesada (até o load) | 82.5 ms | 84.8 ms | -2.3 ms (-3%) |
| Carregar página pesada (DOM pronto) | 32.9 ms | 34.4 ms | -1.5 ms (-4%) |
| JavaScript na página (laço fixo) | 12 ms | 12 ms | +0 ms (+0%) |
| Canvas na página (desenhar e ler 60×) | 127.9 ms | 125.4 ms | +2.5 ms (+2%) |
| Abrir nova aba | 2.6 ms | 2.6 ms | +0 ms (+0%) |
| Trocar de aba | 2.7 ms | 2.8 ms | -0.1 ms (-4%) |
| Abrir uma janela (workspace) sobre a página | 14.4 ms | 13.6 ms | +0.8 ms (+6%) |
| Memória com 10 abas pesadas abertas | 2178.7 MB | 2171.7 MB | +7 MB (+0%) |

Nenhuma medida ficou mais de 10% pior.

## [1.2.4] - 2026-12-14

### Corrigido
- No Azure Portal e no Azure DevOps (e em outros sites que marcam o cabeçalho para o modo aplicativo), a barra de pesquisa não recebia o clique e o duplo clique minimizava a janela: o cabeçalho do site virava área de arrastar a janela. Agora só a interface do Apollo arrasta a janela.

### Desempenho

2026-12-14 · Electron 45.2.1+wvcus · 11th Gen Intel(R) Core(TM) i5-11400F @ 2.60GHz, 12 núcleos, 31 GB · linux 7.3.6-1-cachyos · mediana de 5+ medidas
Comparado com v1.2.3 (bcb46de, 2026-12-10) na mesma máquina.

| Medida | Resultado | Antes | Diferença |
|---|---:|---:|---:|
| Abrir o Apollo (perfil novo) | 399 ms | 407.5 ms | -8.5 ms (-2%) |
| Memória parado, logo depois de abrir | 574.5 MB | 573.5 MB | +1 MB (+0%) |
| Reabrir com 5 abas salvas | 398.2 ms | 403.9 ms | -5.7 ms (-1%) |
| Carregar página pesada (até o load) | 84.8 ms | 79.9 ms | +4.9 ms (+6%) |
| Carregar página pesada (DOM pronto) | 34.4 ms | 33.7 ms | +0.7 ms (+2%) |
| JavaScript na página (laço fixo) | 12 ms | 12.3 ms | -0.3 ms (-2%) |
| Canvas na página (desenhar e ler 60×) | 125.4 ms | 143.8 ms | -18.4 ms (-13%) ✅ melhor |
| Abrir nova aba | 2.6 ms | 2.8 ms | -0.2 ms (-7%) |
| Trocar de aba | 2.8 ms | 3 ms | -0.2 ms (-7%) |
| Abrir uma janela (workspace) sobre a página | 13.6 ms | 15.4 ms | -1.8 ms (-12%) |
| Memória com 10 abas pesadas abertas | 2171.7 MB | 2296.5 MB | -124.8 MB (-5%) |

Nenhuma medida ficou mais de 10% pior.

## [1.2.3] - 2026-12-10

### Corrigido
- "Verificar atualizações" dizia "Não foi possível verificar agora (sem conexão?)" quando o GitHub limitava as consultas (60 por hora por endereço de internet, contando tudo o que sai dele). Agora, nesse caso, a versão nova e as notas vêm do arquivo de atualização da release e do CHANGELOG, que não entram nesse limite.

### Desempenho

2026-12-10 · Electron 45.2.1+wvcus · 11th Gen Intel(R) Core(TM) i5-11400F @ 2.60GHz, 12 núcleos, 31 GB · linux 7.3.6-1-cachyos · mediana de 5+ medidas
Comparado com v1.2.2 (340290f, 2026-12-10) na mesma máquina.

| Medida | Resultado | Antes | Diferença |
|---|---:|---:|---:|
| Abrir o Apollo (perfil novo) | 407.5 ms | 412.4 ms | -4.9 ms (-1%) |
| Memória parado, logo depois de abrir | 573.5 MB | 574.5 MB | -1 MB (0%) |
| Reabrir com 5 abas salvas | 403.9 ms | 402.6 ms | +1.3 ms (+0%) |
| Carregar página pesada (até o load) | 79.9 ms | 79.9 ms | +0 ms (+0%) |
| Carregar página pesada (DOM pronto) | 33.7 ms | 34 ms | -0.3 ms (-1%) |
| JavaScript na página (laço fixo) | 12.3 ms | 12.2 ms | +0.1 ms (+1%) |
| Canvas na página (desenhar e ler 60×) | 143.8 ms | 144.8 ms | -1 ms (-1%) |
| Abrir nova aba | 2.8 ms | 3 ms | -0.2 ms (-7%) |
| Trocar de aba | 3 ms | 2.8 ms | +0.2 ms (+7%) |
| Abrir uma janela (workspace) sobre a página | 15.4 ms | 12.3 ms | +3.1 ms (+25%) |
| Memória com 10 abas pesadas abertas | 2296.5 MB | 2327.5 MB | -31 MB (-1%) |

Nenhuma medida ficou mais de 10% pior.

## [1.2.2] - 2026-12-10

### Alterado
- A janela de versão nova e de novidades mostra as notas formatadas: tabelas (como a de desempenho), listas dentro de listas, listas numeradas, negrito, itálico, código e links (abrem numa aba nova). Antes, a tabela aparecia como linhas de "|" e "---".

### Corrigido
- No formulário do workspace, o resultado de um teste de proxy antigo voltava a aparecer e cobria a mensagem nova (ex.: "informe a porta"), inclusive ao reabrir o formulário.
- O menu do botão direito na página abria preso no canto superior esquerdo da janela (no Wayland); agora abre onde foi o clique.

### Desempenho

2026-12-10 · Electron 45.2.1+wvcus · 11th Gen Intel(R) Core(TM) i5-11400F @ 2.60GHz, 12 núcleos, 31 GB · linux 7.3.6-1-cachyos · mediana de 5+ medidas
Comparado com v1.2.1 (b4dfff3, 2026-12-09) na mesma máquina.

| Medida | Resultado | Antes | Diferença |
|---|---:|---:|---:|
| Abrir o Apollo (perfil novo) | 412.4 ms | 388.7 ms | +23.7 ms (+6%) |
| Memória parado, logo depois de abrir | 574.5 MB | 575 MB | -0.5 MB (0%) |
| Reabrir com 5 abas salvas | 402.6 ms | 384.2 ms | +18.4 ms (+5%) |
| Carregar página pesada (até o load) | 79.9 ms | 76.8 ms | +3.1 ms (+4%) |
| Carregar página pesada (DOM pronto) | 34 ms | 32.5 ms | +1.5 ms (+5%) |
| JavaScript na página (laço fixo) | 12.2 ms | 12.1 ms | +0.1 ms (+1%) |
| Canvas na página (desenhar e ler 60×) | 144.8 ms | 121.4 ms | +23.4 ms (+19%) ⚠️ mais lento |
| Abrir nova aba | 3 ms | 2.6 ms | +0.4 ms (+15%) |
| Trocar de aba | 2.8 ms | 2.7 ms | +0.1 ms (+4%) |
| Abrir uma janela (workspace) sobre a página | 12.3 ms | 11.9 ms | +0.4 ms (+3%) |
| Memória com 10 abas pesadas abertas | 2327.5 MB | 2245.4 MB | +82.1 MB (+4%) |

**Ficou mais lento (> 10%):** Canvas na página (desenhar e ler 60×): 121.4 → 144.8 ms.

Lançada mesmo assim: nada nesta versão mexe no desenho das páginas, e a própria v1.2.1, medida de novo no mesmo dia e na mesma máquina, deu 139.5 ms no Canvas (a máquina estava mais lenta que na medida anterior). Contra essa medida, a diferença é de +4%.

## [1.2.1] - 2026-12-09

### Adicionado
- Congelar abas paradas (ligado por padrão, Configurações → Módulos): a aba fora da tela há 5 minutos tem o JavaScript pausado, como o Chrome faz, e para de gastar processador e bateria. A página continua na memória e volta na hora ao clicar, sem recarregar. Abas tocando som, usando câmera ou microfone, com notificações liberadas (chats, e-mail) ou marcadas como sempre ativas nunca congelam.

### Alterado
- A IA (Claude e OpenAI) só carrega na primeira conversa, em vez de em todo início do Apollo.

### Desempenho

2026-12-09 · Electron 45.2.1+wvcus · 11th Gen Intel(R) Core(TM) i5-11400F @ 2.60GHz, 12 núcleos, 31 GB · linux 7.3.6-1-cachyos · mediana de 5+ medidas
Comparado com v1.2.0 (f5f185e-local, 2026-12-09) na mesma máquina.

| Medida | Resultado | Antes | Diferença |
|---|---:|---:|---:|
| Abrir o Apollo (perfil novo) | 388.7 ms | 395 ms | -6.3 ms (-2%) |
| Memória parado, logo depois de abrir | 575 MB | 571.9 MB | +3.1 MB (+1%) |
| Reabrir com 5 abas salvas | 384.2 ms | 390 ms | -5.8 ms (-1%) |
| Carregar página pesada (até o load) | 76.8 ms | 75.5 ms | +1.3 ms (+2%) |
| Carregar página pesada (DOM pronto) | 32.5 ms | 32.9 ms | -0.4 ms (-1%) |
| JavaScript na página (laço fixo) | 12.1 ms | 12 ms | +0.1 ms (+1%) |
| Canvas na página (desenhar e ler 60×) | 121.4 ms | 123.5 ms | -2.1 ms (-2%) |
| Abrir nova aba | 2.6 ms | 2.7 ms | -0.1 ms (-4%) |
| Trocar de aba | 2.7 ms | 2.6 ms | +0.1 ms (+4%) |
| Abrir uma janela (workspace) sobre a página | 11.9 ms | 14.1 ms | -2.2 ms (-16%) |
| Memória com 10 abas pesadas abertas | 2245.4 MB | 2327.7 MB | -82.3 MB (-4%) |

Nenhuma medida ficou mais de 10% pior.

## [1.2.0] - 2026-12-09

### Adicionado

- Silenciar aba: um alto-falante aparece na aba que toca som; clicar nele silencia (ou devolve o som). Também por Ctrl+M (como no Firefox), pelo botão direito na aba e pelo Ctrl+K, que tem ainda "Silenciar todas as abas" e "Reativar o som de todas as abas". A aba continua silenciada se hibernar e acordar.
- Velocidade e volume do vídeo: ao passar o mouse no vídeo, ao lado de "Vídeo flutuante" aparecem a velocidade (0,25× a 3×) e o volume, que vai até 500% para vídeo ou aula com som baixo (como no Opera). Também pelo Ctrl+K, inclusive com o vídeo flutuando. O reforço de volume fica desativado em vídeo de outro site que não permite processar o som (ele ficaria mudo).
- Aviso de sites perigosos, ligado por padrão: sites de golpe (phishing) e de vírus mostram um aviso no lugar da página, com "Voltar para um lugar seguro" e "Entendo o risco, continuar" (libera o site só naquela aba). Usa as listas públicas que o uBlock Origin usa (malware-filter: OpenPhish, PhishTank, URLhaus), baixadas inteiras a cada 12 h: nenhum endereço visitado sai do computador. Desliga em Configurações → Módulos.
- Saúde das senhas (Configurações → Bitwarden → Verificar senhas): mostra as senhas vazadas, repetidas em mais de um site e fracas, cada uma com "Abrir o site" para trocar. A conferência é feita no computador; as senhas não aparecem na tela. Os vazamentos são procurados no Have I Been Pwned por k-anonimato (só os 5 primeiros caracteres do SHA-1 da senha saem; dá para desligar).
- Esconder um elemento com um clique (botão direito na página → "Esconder um elemento…", ou Ctrl+K): aponte o banner, a caixa de comentários ou o aviso chato e clique; ele some daquele site para sempre (em todas as abas e workspaces). ↑ pega o bloco maior, Esc cancela. "Mostrar de novo os elementos escondidos" desfaz.
- Prévia de link (Shift+Alt+clique no link, como no Firefox, ou botão direito → "Prévia do link"): a página abre numa janela por cima, com a de trás desfocada, sem criar aba. "Abrir em aba" leva para uma aba; Esc ou × fecham. Usa os logins do workspace.
- Instalar um site como aplicativo (botão direito na aba → "Instalar o site como aplicativo", ou Ctrl+K): o site abre numa janela própria, sem abas nem barra de endereço, com os logins do workspace e o bloqueador, e ganha um atalho no menu de aplicativos (Linux) ou no menu Iniciar (Windows), com o ícone do site. Pelo atalho, abre só o aplicativo; links para outros sites viram abas no Apollo. Configurações → Aplicativos lista, abre e remove. No Mac ainda não há atalho no sistema (abre pelo Ctrl+K ou pelas Configurações).
- Mini janela sempre por cima (botão direito na aba → "Abrir em mini janela", ou Ctrl+K): a página da aba vai para uma janelinha no canto da tela, por cima das outras janelas, sem recarregar (vídeo, chat e rolagem continuam). Clicar na aba ou fechar a mini janela traz a página de volta. No KDE (Wayland), o script do KWin do vídeo flutuante também mantém a mini janela por cima.
- Tela dividida em até 4 abas: com a tela já dividida, "Adicionar à tela dividida" (botão direito na aba, Ctrl+K ou o botão da barra lateral) põe mais uma. Duas ou três ficam em colunas; em grade, três viram uma à esquerda e duas empilhadas à direita, e quatro viram 2×2 (a quarta já arruma em grade). As divisórias da grade se arrastam nos dois sentidos (duplo clique: meio a meio). "Tirar da tela dividida" remove só uma aba; fechar uma das três mantém as outras duas divididas. A divisão salva das versões anteriores continua valendo.
- Fechar abas duplicadas (botão direito na aba ou Ctrl+K): fecha as cópias da mesma página no workspace e mantém uma (a ativa, a fixada ou a primeira). Fixadas e páginas iniciais nunca fecham.
- Benchmark de desempenho (`npm run bench`): abre o Apollo e mede abrir, memória, carregar página, trocar de aba e abrir janelas, e compara com a medição anterior. Cada versão passa a ter a tabela de desempenho nas notas (ver `benchmarks/README.md`).

### Alterado
- Os menus do botão direito (na página, na aba, nos grupos, nos painéis, nas permissões e nas pastas de favoritos) agora seguem o visual do Apollo, como os menus das pastas e do "⋯", em vez do menu do sistema. Mostram ✓ nas opções marcadas e os atalhos à direita. Os submenus abrem no lugar, com "Voltar", e funcionam pelo teclado (setas, → entra, ← volta, Esc fecha).

### Corrigido

- O botão Pausar da janela de Proteção só respondia na parte de baixo: a parte sobre a barra de cima arrastava a janela do Apollo. O mesmo valia para os outros botões das janelas e menus que ficam sobre a barra.
- "Desbloquear…" pela chave na barra do endereço já abre o Bitwarden com o cursor na senha mestra, pronto para digitar.
- As janelas do Bitwarden, da proteção e das permissões às vezes não fechavam, nem clicando fora nem em outro botão. Agora qualquer clique fora fecha, e clicar de novo no mesmo botão também.
- O botão "Vídeo flutuante" em cima do vídeo não aparecia no YouTube (e em outros sites que exigem Trusted Types).

### Desempenho

Medido no commit 8c2ae9b (antes só da mudança nos menus).

2026-12-09 · Electron 45.2.1+wvcus · 11th Gen Intel(R) Core(TM) i5-11400F @ 2.60GHz, 12 núcleos, 31 GB · linux 7.3.6-1-cachyos · mediana de 5+ medidas
Comparado com v1.1.0 (271edb6-local, 2026-12-09) na mesma máquina.

| Medida | Resultado | Antes | Diferença |
|---|---:|---:|---:|
| Abrir o Apollo (perfil novo) | 498.7 ms | 509.5 ms | -10.8 ms (-2%) |
| Memória parado, logo depois de abrir | 684.2 MB | 683.8 MB | +0.4 MB (+0%) |
| Reabrir com 5 abas salvas | 517.8 ms | 505.9 ms | +11.9 ms (+2%) |
| Carregar página pesada (até o load) | 82.7 ms | 78.9 ms | +3.8 ms (+5%) |
| Carregar página pesada (DOM pronto) | 36 ms | 34.5 ms | +1.5 ms (+4%) |
| JavaScript na página (laço fixo) | 12.1 ms | 12.3 ms | -0.2 ms (-2%) |
| Canvas na página (desenhar e ler 60×) | 137.5 ms | 131.4 ms | +6.1 ms (+5%) |
| Abrir nova aba | 2.8 ms | 2.7 ms | +0.1 ms (+4%) |
| Trocar de aba | 3 ms | 2.8 ms | +0.2 ms (+7%) |
| Abrir uma janela (workspace) sobre a página | 14.4 ms | 12.9 ms | +1.5 ms (+12%) |
| Memória com 10 abas pesadas abertas | 2428.4 MB | 2421.8 MB | +6.6 MB (+0%) |

Nenhuma medida ficou mais de 10% pior.

## [1.1.0] - 2026-12-06

### Adicionado
- Versão para macOS (Apple Silicon e Intel, `.dmg` e zip). Usa os botões nativos da janela sobre a barra lateral, tem o menu do Mac (Copiar, Colar…), abre links de outros apps e mostra ⌘ nas dicas de atalho. Ainda sem assinatura da Apple: na primeira abertura é preciso liberar o app (veja o README), e atualizar é baixar a versão nova.

### Alterado
- Janela de criar e editar workspace no visual novo: cabeçalho com o ícone, ícone e cor em cima e as opções em cartões (abas, privacidade, rede, temporário), com o rodapé fixo. Na privacidade, Padrão, Bloquear e Permitir ficam lado a lado em cada proteção. A janela é um pouco mais larga e tem o mesmo tamanho ao criar e ao editar.
- As outras janelas também no visual novo, com cabeçalho e ícone, corpo que rola e rodapé fixo: novo painel lateral, favorito, gerenciar favoritos, importar, ler depois, novidades da versão, abrir no celular, compartilhar a tela, passkey e códigos de verificação. As opções de ligar e desligar viraram interruptores.
- O botão Bitwarden da barra lateral agora se chama Segurança.
- Atrás das janelas abertas no meio (workspace, ler depois, histórico…), a tela fica só desfocada, sem escurecer nem clarear. A página do site aparece desfocada no lugar dela, em vez de sumir.
- Página de erro como cartão, com um ícone para cada aviso (sem conexão, sem HTTPS, modo foco). O modo leitura ganhou um acabamento mais limpo.

## [1.0.0] - 2026-12-06

### Adicionado
- Grupos salvos no workspace: ligue "Salvar no workspace" no grupo (janela do grupo ou botão direito no nome). Ao fechar, ele fica na barra lateral, em "Grupos salvos", e um clique reabre todas as abas no grupo, com o mesmo nome e cor. Botão direito no grupo salvo para esquecer.
- Configurações → Aparência: tema do sistema, claro, escuro ou personalizado. O personalizado parte do claro ou do escuro e deixa escolher a cor de destaque e o tom do fundo (com as cores prontas ou qualquer outra); vale na interface, nas janelas por cima da página e nos sites que têm versão clara e escura.

### Alterado
- Visual novo, claro e limpo (inspirado no Safari), com tema escuro quando o sistema está escuro:
  - Janela sem a barra de título do sistema. A barra de cima vai de ponta a ponta, com voltar/avançar/recarregar, o workspace e o campo de endereço no meio; à direita, as bolinhas amarela, verde e vermelha minimizam, maximizam e fecham. O espaço livre arrasta a janela.
  - Os botões da página (permissões, Bitwarden, bloqueios, zoom, tradução, modo leitura, voz, ler depois, favorito) ficam dentro do campo de endereço. As abas ficam numa faixa embaixo.
  - Barra lateral esquerda com os workspaces (ícone e nome) e os favoritos. O botão no canto da barra de cima recolhe a barra: só os ícones, uma linha separando workspaces de favoritos, e o nome ao passar o mouse. A barra horizontal de favoritos saiu.
  - Pasta de favoritos aparece com as duas primeiras letras do nome (Streaming → "St"); o clique abre um menu com o que tem dentro, por cima da página.
  - Barra da direita: os sites fixos em cima e as funcionalidades embaixo. O botão "⋯" lista todas (IA, notas, foco, busca, ler depois, histórico, downloads, memória, captura, tela dividida): clique para abrir, ou ligue o interruptor para fixar na barra.
  - Download em andamento: um anel de progresso no canto direito da barra de cima; passe o mouse para ver o arquivo e a porcentagem, e clique para abrir a pasta. Downloads sai da barra da direita (dá para fixar pelo "⋯").
  - Vídeo flutuante: o botão aparece em cima do próprio vídeo ao passar o mouse (como no Opera), em vez de no campo de endereço.
  - Tela dividida: as duas páginas se juntam numa animação ao abrir, com uma alça no vão do meio.
  - Os números de logins e de bloqueios ficam em texto ao lado da chave e do escudo, sem a bolinha.
  - Avisos (permissão, salvar senha, modo foco, sem conexão, versão nova, modo leitura) viram cartões com ícone colorido, o começo em negrito e o botão principal por último. Localizar ganha um campo com lupa e o contador dentro; a leitura em voz alta vira um player com botões redondos.
  - Painel de IA e notas como cartões com borda e cantos arredondados, com a página do assistente dentro. Abas dos assistentes em bloco e botões com nome (Página, Trecho, Captura, Levar para…, Nova conversa, Recarregar); em painel estreito, os menos usados ficam só no ícone.
  - Janela da chave do Bitwarden no lugar do menu: conta e estado, "Bloquear", os logins do site com "Preencher" (e o "⋯" para copiar usuário, senha e código), cartões, endereços, códigos e gerar senha. A busca acha também os logins de outros sites, para copiar.
  - Escudo e permissões do site em janelas no mesmo formato da chave, no lugar dos menus. Proteção: cada proteção com um interruptor (e quanto anúncios e rastreadores bloquearam nesta página), "Pausar" no canto e "Usar o padrão neste site" quando há ajuste. Permissões: Padrão, Permitir e Bloquear lado a lado em cada uma. A janela continua aberta enquanto você ajusta.
  - Monitor de memória flutua no canto inferior direito da página, por cima dela, em vez de ocupar uma coluna: total, barra do limite e as abas, com "Hibernar".
  - Configurações: busca na lateral, e as opções de liga/desliga viram linhas com nome, descrição e interruptor, agrupadas em cartões. A privacidade geral também vira interruptores.
  - Downloads e histórico em folhas: tipo do arquivo, barra de progresso fina e botões com nome; no histórico, a busca com lupa e um quadradinho colorido por site. Clique fora ou Esc fecham.
  - Novo workspace com as cores do visual e a prévia do ícone; grupo de abas com a prévia da etiqueta e as ações (nova aba no grupo, recolher, desagrupar, fechar). Bitwarden com cabeçalho (conta e estado, botão Bloquear) e rodapé (sincronização e bloqueio automático).
  - Busca de abas e comandos (Ctrl+K) com lupa, "Esc" e um ícone em cada linha.
  - Captura: a imagem fica no lugar da página e a barra flutua em cima, com Área, Parte visível e Página inteira; a área escolhida tem alças e mostra o tamanho.

## [0.14.0] - 2026-12-05

### Adicionado
- Painel de IA (botão ✦ na barra da direita, ou Ctrl+K): converse com o Claude, o ChatGPT ou o Gemini ao lado da página, com a sua chave de API (Configurações → IA: "Salvar e testar" confere a chave e lista os modelos da sua conta). A chave fica cifrada pelo chaveiro do sistema e só vai ao próprio provedor. Escolha o modelo no topo do painel; as respostas chegam aos poucos e dá para parar no meio. O botão de página inclui o texto da aba atual na pergunta; no botão direito, "Perguntar à IA sobre esta página" ou "…sobre o trecho" (com texto selecionado). A conversa não é guardada: some em "Nova conversa" ou ao fechar o Apollo.
- Painel de IA com a sua assinatura: a barra no topo do painel troca entre Claude, ChatGPT e Gemini (o site oficial de cada um, logado com a sua conta, então vale a assinatura Pro/Plus) e a conversa com chave de API. Cada um continua aberto ao trocar, sem perder a conversa. Os botões da barra põem no campo de mensagem do assistente o texto da página, o trecho selecionado ou uma captura; "Levar para…" copia o que você escreveu para outro assistente, para comparar respostas. Nada é enviado sozinho: você revisa e aperta Enter. O login fica salvo no workspace (cada workspace pode usar outra conta). Quais assistentes aparecem, e em que ordem, em Configurações → IA.
- Capturar página (Ctrl+Shift+S, botão direito na página, Ctrl+K ou a câmera do painel de IA): área visível ou página inteira, com pré-visualização. Arraste na imagem para ficar só com uma parte; depois copie, salve em PNG ou mande ao painel de IA ("Perguntar à IA").
- Gestos do mouse: segure o botão direito na página, desenhe e solte. ← voltar, → avançar, ↑↓ recarregar, ↓ nova aba, ↓→ fechar a aba, ↑ reabrir a última fechada, ↑→ / ↑← próxima / anterior. Clique direito sem arrastar abre o menu (ao soltar o botão). Lista e opção para desligar em Configurações → Gestos do mouse.
- Modo foco: o botão ◎ na barra da direita (ou Ctrl+K) liga o bloqueio dos sites que distraem por 25 min, 50 min, 1 h 30, 3 h ou até desligar; também pode ligar sozinho em dias e horário escolhidos. Abas abertas nesses sites viram um aviso, e a barra oferece "Liberar por 5 minutos" e "Desligar". A lista de sites (já vem com YouTube, Instagram, Facebook, X, TikTok, Reddit e Netflix), o horário e os workspaces onde vale ficam em Configurações → Modo foco.
- Cartão e endereço pelo Bitwarden: os cartões e as identidades do cofre aparecem no menu da chave (e em "Bitwarden: cartão ou endereço…" no botão direito de um campo). "Preencher" completa nome, CPF (campo "SSN" do Bitwarden), e-mail, telefone, CEP, rua, complemento, bairro (endereço 3), cidade, UF e país, ou número, titular, validade e código do cartão. Campos já digitados ficam como estão. Cartão só em página segura (https); "Copiar número" e "Copiar código de segurança" servem para formulários dentro de quadros de pagamento.
- Notas por site: botão de notas na barra da direita abre um painel ao lado da página para anotar sobre o site (vale para todas as páginas dele, em cada workspace). Salva sozinho enquanto você digita; o botão ganha um ponto quando o site tem nota, e o painel lista as outras notas do workspace (clique para abrir o site). Apagar o texto apaga a nota.
- "Ler depois" offline: ao guardar uma página, o Apollo salva uma cópia dela (texto, imagens e estilo, num arquivo só). Sem internet ou com o site fora do ar, a página abre pela cópia, com um aviso e o botão "Tentar o site de novo"; na lista, o botão ⤓ abre a cópia direto. Tirar da lista apaga a cópia. Liga por padrão; em Configurações → Favoritos dá para desligar e apagar as cópias.

- Leitura em voz alta com voz natural gerada no seu computador (Piper): o botão de alto-falante na barra de endereço (ou Ctrl+Shift+U, Ctrl+K, botão direito na página) lê o artigo da página; com texto selecionado, lê só o trecho (também por "Ler o trecho em voz alta" no botão direito). A barra mostra o trecho atual, com pausar, voltar, avançar, velocidade (0,75× a 2×) e parar; trocar de aba não interrompe. A voz segue o idioma da página (português do Brasil, inglês ou espanhol) ou a escolhida em Configurações → Idiomas. O texto não sai do computador; na primeira leitura de cada idioma a voz (~63 MB, mais 18 MB de dados de pronúncia uma vez só) é baixada e conferida pelo hash, e depois funciona sem internet.
- Grupos de abas: arraste o nome (chip) do grupo para levá-lo inteiro para outra posição, entre as abas ou antes/depois de outro grupo.

### Alterado
- O botão + da barra de abas abre a aba nova sempre no fim, fora de qualquer grupo (antes ela nascia ao lado da aba atual e entrava no grupo dela).
- Dependências atualizadas (tldts, vitest, electron-builder e outras), sem nenhum alerta de segurança do npm.

### Corrigido
- Configurações: as caixas de seleção apareciam em cima do texto (em vez de ao lado) em todas as seções.

## [0.13.0] - 2026-12-01

### Adicionado
- Só conexões seguras (HTTPS), ligado por padrão: endereços http:// abrem pela versão segura. Se o site não tiver HTTPS, aparece um aviso com "Continuar no site sem segurança", que libera aquele site só naquela aba. Rede local (localhost, IPs, nomes sem ponto, .local, .lan…) fica de fora. Desligável por site (escudo → Mais proteções), workspace ou em Configurações, como as outras proteções.
- Proteção contra impressão digital, ligada por padrão: canvas, WebGL e áudio respondem com um ruído mínimo e invisível, diferente para cada site e a cada vez que o Apollo abre; a placa de vídeo aparece como genérica e o número de núcleos varia. Assim, sites e rastreadores não conseguem reconhecer seu computador sem cookies. Desligável por site (escudo → Mais proteções) se algum site estranhar.
- Proxy por workspace (botão direito no workspace → Rede): cada workspace sai pela internet do seu jeito — proxy do sistema (padrão), direto, ou um proxy HTTP, HTTPS ou SOCKS5 com usuário e senha (a senha fica cifrada pelo chaveiro do sistema e só é entregue ao próprio proxy). Exceções por endereço ("*.empresa.com, 10.0.0.0/8"); o próprio computador nunca passa pelo proxy. "Salvar e testar" mostra o IP e o país com que os sites veem você. Vale na hora, sem reiniciar.
- Tradução de páginas no seu computador (motor do Firefox Translations): quando a página está em outro idioma, aparece o botão "A文" na barra de endereço. A página é traduzida no lugar (botões, links e formulários continuam funcionando), o que aparece depois também é traduzido, e um clique volta ao original. O texto da página nunca sai do computador. Na primeira vez de cada idioma o modelo (~20 a 45 MB) é baixado e conferido pelo hash; depois funciona sem internet. Inglês, espanhol, francês, alemão, italiano, holandês, polonês, russo, ucraniano, tcheco, búlgaro, estoniano, persa, islandês e norueguês (os sem modelo direto passam pelo inglês). Idioma de destino e espaço dos modelos em Configurações → Idiomas.
- Ler depois: o marcador na barra de endereço guarda a página numa lista de leitura própria do workspace, separada dos favoritos (botão direito num link → "Ler depois" também). A lista fica no rodapé da barra direita, com o número de não lidos; abrir pela lista marca como lida (dá para desmarcar ou tirar da lista).
- Modo escuro forçado por site (botão direito na página → "Modo escuro neste site", ou Ctrl+K): inverte as cores de sites que não têm tema escuro, mantendo fotos e vídeos com as cores certas. Vale na hora em todas as abas do site e já nasce escuro nas próximas visitas, sem piscar branco.
- QR code do endereço (botão direito na página ou Ctrl+K): para abrir a página no celular. Gerado no próprio Apollo, sem serviço externo.
- Apagar dados do site ao fechar (escudo → "Apagar dados deste site ao fechar"): cookies, armazenamento local, IndexedDB, service workers e cache do site somem quando a última aba dele fecha e ao fechar o Apollo. Ligado no workspace ou em Configurações, apaga todos os sites, menos os que você desmarcar.

## [0.12.0] - 2026-11-25

### Adicionado
- Passkeys pelo Bitwarden: sites que pedem "entrar com passkey" ou "criar passkey" agora funcionam no Apollo (antes, no Linux, o pedido ficava travado). O Apollo mostra uma janela para escolher a passkey (ou onde salvar a nova, num login existente ou novo) e usa as passkeys guardadas no seu Bitwarden, as mesmas da extensão e do celular. Quando o site oferece a passkey no campo de login, ela aparece no menu da chave da barra de endereço. No Windows, dá para usar o Windows Hello ou uma chave de segurança no lugar.
- App autenticador pelo Bitwarden (códigos de verificação de 6 dígitos):
  - Ao preencher usuário e senha de um login com autenticador, o código vai para a área de transferência e, quando a tela seguinte pede o código, o Apollo preenche sozinho (campo único ou uma caixinha por dígito).
  - No menu da chave: "Preencher código de verificação" em cada login, "Códigos de verificação…" (lista com todos os códigos e o tempo restante; clicar copia) e "Configurar app autenticador desta página…", que lê o QR code que o site mostra (ou a chave colada), guarda no login do Bitwarden e já preenche o código de confirmação.

### Corrigido
- Gerenciador de favoritos: cliques nos botões (＋, ✎, 🗑) às vezes não faziam nada enquanto uma aba carregava, porque a lista era redesenhada a cada atualização. Agora só é redesenhada quando os favoritos mudam.
- Gerenciador de favoritos: o ícone de cada site não tinha tamanho fixo. Ícones grandes apareciam no tamanho original, e quando um ícone falhava e virava a inicial, a linha mudava de largura sob o mouse.

## [0.11.0] - 2026-11-23

### Adicionado
- Favoritos dentro de pastas da barra agora mostram o ícone do site no menu da pasta (PNG, JPEG e .ico). O ícone é baixado uma vez e guardado em memória; na primeira vez que a pasta abre, o menu espera no máximo 0,6 s por ele.

### Corrigido
- Compartilhar tela no Teams (Linux): quem assistia via tudo preto. A captura estava certa, mas o vídeo em H.264 era codificado pela placa de vídeo (VA-API) em quadros que o outro lado não conseguia decodificar. A codificação por hardware foi desligada; a decodificação (vídeos, YouTube) continua pela placa.

## [0.10.1] - 2026-11-23

### Corrigido
- Links abertos por apps feitos em Electron (login do Claude Desktop, VS Code, Slack, Discord…) não abriam no Apollo: o Apollo herdava uma variável desses apps (`CHROME_DESKTOP`) e fechava ao iniciar, antes de receber o link. A entrada do Apollo no menu passa a chamá-lo sem essa variável, e a entrada antiga se atualiza sozinha ao abrir o Apollo.

## [0.10.0] - 2026-11-13

### Adicionado
- Sugestões na barra de endereço, como no Opera: ao digitar, aparecem as pesquisas sugeridas pelo Google e, separados, o que casa no histórico, nos favoritos e nas abas abertas do workspace (sem acento, palavras em qualquer ordem). Setas escolhem, Enter ou clique abrem, Esc fecha. O site que começa com o digitado completa o domínio na própria barra ("you" → youtube.com). Para as pesquisas sugeridas, vai ao Google só o texto digitado (sem cookies nem login); dá para desligar em Configurações → Histórico, e nos workspaces temporários nunca é usado.

### Corrigido
- KDE: depois de uma atualização do AppImage, o navegador padrão (links de outros apps) continuava chamando o arquivo antigo, que não existe mais. A entrada do Apollo no menu era corrigida, mas o KDE não percebia; agora ele refaz o cache de aplicativos na hora.

## [0.9.2] - 2026-11-12

Mesmo conteúdo da 0.9.1, que não chegou a ser publicada (o release falhou no CI).

### Corrigido
- Atualização do AppImage ("Instalar e reiniciar"): o Apollo não abria de novo, e o arquivo mudava de nome a cada versão (Apollo-0.8.0.AppImage → Apollo-0.9.0.AppImage), quebrando o atalho do menu e o navegador padrão. Agora o AppImage se chama sempre `Apollo.AppImage` (a atualização grava por cima do mesmo arquivo), a versão nova abre sozinha depois que a antiga fecha, e a entrada do Apollo no menu acompanha o arquivo (e se conserta ao abrir, se apontar para um AppImage que não existe mais). Na primeira atualização com essa correção o arquivo passa a se chamar `Apollo.AppImage`.

## [0.9.1] - 2026-11-11

Não publicada: os testes do release falharam por um erro do espelho de pacotes do Ubuntu. O conteúdo saiu na 0.9.2.

## [0.9.0] - 2026-11-11

### Adicionado
- Câmera e microfone nos painéis laterais (chamadas no WhatsApp/Teams do painel): o pedido aparece na barra de permissão, marcado "(painel)"; o menu do painel ganhou Permissões (câmera, microfone, notificações: permitir, bloquear ou perguntar).
- Importar favoritos do Opera, Chrome, Edge, Brave, Chromium e Firefox instalados no computador (Configurações → Favoritos → Importar de outro navegador): cada perfil aparece com a quantidade; os favoritos entram numa pasta nova da barra do workspace escolhido, com as pastas de lá (inclusive a Discagem rápida do Opera).
- Modelos de issue (bug, sugestão) e de PR; relato privado de falhas de segurança.
- Pacote no AUR (`apollo-browser-bin`), atualizado automaticamente a cada versão; instalado assim, o aviso de versão nova manda atualizar pelo gerenciador de pacotes.
- Todo PR para `dev` ou `main` precisa da aprovação do mantenedor (CODEOWNERS + regra do repositório).
- Ícone do Apollo: um sol de raios ondulados (instaladores, AppImage, janela e menu de aplicativos). Gerado por `scripts/make-icon.mjs`.
- Ícones nos workspaces: escolha um emoji (grade de sugestões ou cole qualquer um) para aparecer na barra lateral no lugar da primeira letra. Sincroniza entre computadores.

### Corrigido
- Clicar numa notificação criada pelo service worker do site (WhatsApp, Teams e outros usam esse tipo) não levava a lugar nenhum. Agora leva à aba do site (a mais recente, mesmo em outro workspace), ou ao painel dele, ou abre o site numa aba.
- Monitor de memória mostrava quase o dobro do real (ex.: 5,5 GB com o sistema marcando 2,8 GB): somava a memória residente de cada processo, contando várias vezes o que os processos do Chromium compartilham. Agora usa o PSS no Linux e a memória privada no Windows — o total bate com o gerenciador de tarefas.

### Removido
- Cópia das versões para o repositório antigo `apollo-releases` (descontinuado): as versões ficam só em davidosanjoss/apollo.

## [0.8.0] - 2026-11-10

### Corrigido
- Ctrl+R num terminal web (busca no histórico de comandos) recarregava a página. Como no Chrome, atalhos que não são do navegador (recarregar, buscar, imprimir, zoom, Ctrl+K…) vão primeiro para a página; se ela não usar, o Apollo age.
- Login do Google recusado ("This browser or app may not be secure"): ao tirar o "Electron" do user agent, as client hints (navigator.userAgentData e os cabeçalhos sec-ch-ua) sumiam; agora o Apollo se apresenta como um Chromium comum, com marca e versão (sem fingir ser o Google Chrome). Painéis "versão para celular" se apresentam como celular.

### Adicionado
- Código aberto sob a GPL-3.0-or-later, com guia de contribuição (CONTRIBUTING.md). As versões agora são publicadas no próprio repositório (davidosanjoss/apollo); o atualizador e o aviso de versão olham para lá (as instalações antigas continuam recebendo pelo apollo-releases durante a transição).
- Navegador padrão: Configurações → Sobre → "Tornar o Apollo o navegador padrão" (Linux: entrada no menu de aplicativos com ícone e registro pelo xdg-settings, vale para KDE/GNOME; Windows: abre a escolha de aplicativos padrão). Links de outros programas abrem numa aba (na vazia, se houver), com o Apollo aberto ou não.
- Login do Google: nas páginas de login (accounts.google.com, accounts.youtube.com) o Apollo usa a identificação original do Electron, que o Google aceita — "igual ao Chrome" ou "como Firefox" ele recusa. Nos outros sites continua a identificação limpa. Opção em Configurações → Privacidade (ligada).
- Senhas por subdomínio: por padrão, cada senha só é oferecida no subdomínio onde foi salva (ex.: moodle.ufmg.br, não sistemas.ufmg.br). Configurações → Bitwarden: voltar ao domínio inteiro. A regra de cada login no Bitwarden tem prioridade; logins novos salvos pelo Apollo já levam a regra.
- Vídeo flutuante sempre por cima das outras janelas (Configurações → Vídeo, ligado por padrão). No KDE Plasma (Wayland) o Apollo pede isso ao KWin com um script temporário que só mexe nas janelas de vídeo flutuante do próprio Apollo, descarregado ao fechar.
- Sincronização entre computadores pelo Google Drive ou OneDrive (Configurações → Sincronização): workspaces, favoritos com pastas, painéis, personalizações e preferências. Tudo é cifrado no computador com uma senha de sincronização sua antes de ir para a nuvem, numa pasta do aplicativo (o Apollo não vê seus arquivos). Abas, histórico, cookies, logins e senhas não sincronizam. Precisa de um ID de aplicativo do Google/Microsoft: passo a passo em docs/SYNC.md.
- Tela dividida: duas abas lado a lado (botão direito na aba → "Dividir a tela com a aba atual", ou Ctrl+K). Clique numa metade para ela virar a ativa (faixa colorida no topo; barra de endereço, Ctrl+F e zoom seguem a ativa); arraste a divisória para ajustar (duplo clique: meio a meio); trocar os lados ou sair pelo mesmo menu. Lembrada por workspace, inclusive depois de reiniciar; fechar uma das abas desfaz.
- Modo leitura (F9, botão na barra de endereço quando a página parece um artigo, ou Ctrl+K): só o texto e as imagens do artigo, sem menus, anúncios nem scripts da página; tamanho do texto, fonte (com/sem serifa) e tema (claro, sépia, escuro) salvos. Sair recarrega a página original.
- Vídeo flutuante (picture-in-picture): botão na barra de endereço quando a página tem vídeo, "Vídeo flutuante" no botão direito do vídeo (inclusive YouTube/streaming) e no Ctrl+K. Configurações → Vídeo: flutuar automaticamente ao trocar de aba. A aba com vídeo flutuando não hiberna.
- Lista de downloads guardada por 7 dias (Configurações → Downloads: só enquanto o Apollo está aberto, 1, 7, 30 ou 90 dias). Downloads interrompidos ao fechar aparecem como "falhou"; os arquivos nunca são apagados.

## [0.7.0] - 2026-11-10

### Adicionado
- Hibernação "Ao sair da aba": a aba libera a memória assim que você troca de aba (exceções continuam: áudio, formulário não enviado, sempre ativa).
- Workspace fora da tela: as abas de um workspace em que você não está hibernam após 10 min (ajustável: ao sair do workspace, 5–60 min ou a mesma regra).
- Aviso de versão nova em qualquer instalação (inclusive tar.gz e pacotes): uma janela mostra as novidades da versão, com "Baixar e instalar" (AppImage/Windows) ou "Abrir a página de download", "Depois" e "Pular esta versão". Depois de atualizar, as novidades da versão aparecem uma vez. A consulta vai só à página pública de versões, sem nenhum dado seu.
- Configurações viraram uma página, com navegação lateral: Privacidade, DNS seguro, Histórico, Downloads, Favoritos, Idiomas, Bitwarden, Módulos e personalizações (antes um diálogo à parte) e Sobre o Apollo (versão e "Verificar atualizações"). Fecha no ✕, com Esc ou ao trocar de aba; volta na última seção aberta.
- Barra de favoritos por workspace (Ctrl+Shift+B mostra/esconde), com pastas e subpastas: pastas abrem como menu (subpastas em submenus, "Abrir todos em abas"), o que não cabe vai para o "»", arrastar reordena ou põe dentro de uma pasta, botão direito para editar, renomear, nova pasta/subpasta, excluir. "Gerenciar favoritos" mostra a árvore inteira (arrastar, renomear, excluir). O diálogo do favorito ganhou a escolha da pasta.
- Busca, histórico, downloads e monitor de memória agora ficam no rodapé da barra lateral direita. Novo: janela de histórico (Ctrl+H), por dia, com busca, apagar um item ou tudo.
- Novo ícone para as permissões do site (controles deslizantes, sem confundir com as Configurações).
- Notificações: sem decisão, o site agora vê "perguntar" (antes via "negado" e WhatsApp/Gmail nem pediam) e o pedido aparece na barra do Apollo. "Permitir" sem "Lembrar" vale até fechar o Apollo (antes a notificação falhava logo depois de permitir). Clicar numa notificação leva à aba (mesmo em outro workspace) ou abre o painel. Menu do painel → Notificações: permitir, bloquear ou perguntar.
- Imprimir (Ctrl+P, também no botão direito), tela cheia (F11: só a página, sem abas/barras; aviso de como sair) e ferramentas do desenvolvedor (F12 ou Ctrl+Shift+I, em janela própria). Também no Ctrl+K.
- Vídeo em tela cheia (YouTube etc.) agora cobre a janela inteira — antes ficava preso no espaço da aba, com a interface visível.
- Histórico pesquisável no Ctrl+K: páginas visitadas do workspace, sem acento e com as palavras em qualquer ordem, mais visitadas e recentes primeiro (sem repetir abas abertas e favoritos). Nunca nos workspaces temporários; últimos 90 dias. Configurações → Histórico: desligar ou apagar tudo.
- Zoom por site: Ctrl+= / Ctrl+- / Ctrl+0 e Ctrl+roda do mouse, em degraus como no Chrome; guardado por site em cada workspace (vale para todas as abas do site e sobrevive ao reinício). Indicador "125%" na barra (clique volta a 100%) e ações no Ctrl+K.
- Downloads: vão direto para a pasta Downloads, sem sobrescrever ("nota (1).pdf"); botão ↓ na barra com anel de progresso e lista (pausar, retomar, cancelar, abrir, mostrar na pasta, limpar). Configurações → Downloads: perguntar onde salvar cada arquivo. "Salvar como…" no botão direito sempre pergunta.
- Localizar na página (Ctrl+F): barra com contagem ("2 de 5"), Enter/F3/Ctrl+G para o próximo e Shift para o anterior, Esc fecha; fecha sozinha ao trocar de aba.
- Menu de contexto nas páginas e painéis (botão direito): link (abrir em nova aba ou em segundo plano, copiar endereço/texto, salvar), imagem (abrir, copiar, copiar endereço, salvar), vídeo/áudio, texto selecionado (copiar, pesquisar no Google), campos (desfazer, recortar, colar, colar sem formatação, sugestões do corretor e "adicionar ao dicionário", Bitwarden), página (voltar, avançar, recarregar, ver código-fonte) e Inspecionar.
- Aba de código-fonte guarda o "view-source:" (antes reabria a página normal ao restaurar).
- Favoritos por workspace: estrela na barra de endereço ou Ctrl+D (abre um diálogo para editar nome e endereço, ou remover); aparecem como blocos na página inicial (clique abre na mesma aba, Ctrl/botão do meio em nova aba, botão direito edita, arrastar reordena) e no Ctrl+K.
- Compartilhar a tela (Teams, Meet…): seletor do Apollo com miniaturas — uma aba do Apollo (com o áudio dela, se quiser), ou tela/janela (no Linux/Wayland pelo seletor do próprio sistema; no Windows com miniaturas e som do computador opcional). Cancelar recusa o pedido. A aba compartilhada continua sendo transmitida mesmo quando você troca de aba, e não hiberna enquanto isso.
- Nova aba sem processo: a página inicial é desenhada pela própria interface; o processo do site só nasce quando você abre um endereço (Ctrl+T instantâneo e menos memória com abas vazias). "Voltar" continua levando à página inicial.
- Corretor ortográfico em português (Brasil) e inglês por padrão (antes baixava só inglês); Configurações → Corretor ortográfico: só português ou desligado (desligado não baixa nenhum dicionário).
- Painéis laterais: "Hibernar agora" e "Hibernar quando fechado" (nunca — padrão, para mensageiros —, ao fechar, ou após 30 min/2 h/8 h). Painel tocando áudio nunca hiberna; hibernado aparece esmaecido no trilho.

### Corrigido
- Mudar a largura de um painel desligava a "versão para celular" dele.
- Um erro inesperado no processo principal podia travar o navegador inteiro (agora é só registrado no log).

## [0.6.0] - 2026-11-10

### Adicionado
- Painéis laterais (como os mensageiros do Opera): sites fixos numa coluna à direita (WhatsApp, Telegram, Teams, agendas, Spotify…), cada um com os logins de um workspace escolhido. Abrem ao lado da página (que encolhe), continuam vivos quando fechados e só carregam quando abertos pela primeira vez. Largura ajustada arrastando a borda esquerda do painel e salva para cada painel (duplo clique na borda volta ao padrão). Opções no botão direito: recarregar, versão para celular, largura padrão, remover. Links abertos no painel viram abas do workspace dele.
- Módulos (Configurações → Módulos e personalizações, ou pela paleta): ligar/desligar GPC, filtros cosméticos e scriptlets, oferecer salvar senhas, hibernação automática e personalizações.
- Personalizações por site: seu CSS e JavaScript nos sites escolhidos (ex.: esconder comentários do YouTube, acelerar vídeos do Moodle). O JavaScript roda num mundo isolado: mexe na página, mas não enxerga as variáveis dela nem o Apollo. Valem a partir do próximo carregamento da página.
- Paleta de comandos (Ctrl+K ou a lupa na barra): busca abas de todos os workspaces, troca de workspace, ações (nova aba, reabrir, fixar, duplicar, agrupar, hibernar, monitor de memória, pausar proteção, Bitwarden, gerar senha, configurações) e abre endereços ou pesquisas. Busca tolerante, sem se importar com acentos.

### Corrigido
- Linux/Wayland: o log não se enche mais de "Unable to set image transfer function" (gerenciamento de cor do Wayland desligado; sem efeito em imagem SDR).
- `npm run diagnose` não mostra mais como erro o cookie de sessão (o Apollo o restaura por conta própria).
- ⚙ → "Módulos e personalizações…" deixava a tela escura sem mostrar o diálogo (a página voltava por cima ao trocar de um diálogo para outro).

## [0.5.0] - 2026-11-10

### Adicionado
- Bitwarden nativo (sem extensão): conectar com a chave de API pessoal + senha mestra (bitwarden.com, bitwarden.eu ou servidor próprio/Vaultwarden). A senha mestra nunca sai do computador; o cofre fica cifrado na memória e senhas só são decifradas na hora do uso.
- Chave do Bitwarden na barra de endereço: mostra quantos logins servem para o site (regras de correspondência do Bitwarden) e abre um menu para preencher, copiar usuário/senha ou o código de verificação (TOTP). Ctrl+Shift+L preenche o primeiro login. Senha copiada é apagada da área de transferência em 30 s.
- Preenchimento seguro: só no frame principal, conferindo na hora que a página ainda é do site do login; login https nunca é oferecido em página http; campos escondidos (armadilhas) são ignorados. Funciona em logins de duas etapas (e-mail primeiro, senha depois).
- Salvar senhas no Bitwarden: ao fazer login num site, uma barra oferece salvar (ou atualizar, se a senha mudou), "Agora não" ou "Nunca neste site". Funciona com logins em duas etapas. Com o cofre bloqueado, a barra pede para desbloquear e depois salva. Atualizar troca só a senha: notas, campos, TOTP e passkeys ficam intactos, e a senha antiga vai para o histórico.
- Gerador de senhas no menu da chave: "Gerar senha e preencher" (preenche senha e confirmação de cadastros) e "Gerar senha e copiar"; tamanho e símbolos configuráveis no diálogo do cofre.
- Bloqueio automático do cofre: após um tempo sem usar o computador (padrão 15 min), ao bloquear a tela, ao suspender e ao fechar o Apollo. Desbloqueio funciona sem internet (cópia local cifrada com o chaveiro do sistema).
- Compatibilidade testada contra servidor real (Vaultwarden) e o CLI oficial do Bitwarden, inclusive contas Argon2id e itens de organização.

### Corrigido
- O contador de bloqueios do escudo podia mostrar menos itens que o real (zerava tarde demais em máquinas lentas).
- Conectar ao bitwarden.com falhava com "HTTP 400: No client version header found": o servidor oficial exige a versão do cliente em toda requisição (o Vaultwarden não exige).
- Avisos de API descontinuada do Electron (chaveiro do sistema): cookies de sessão e segredos do Bitwarden passam a usar a API assíncrona; o segredo do Bitwarden é regravado com a chave atual do chaveiro a cada sincronização.
- Elementos que deveriam estar escondidos em diálogos apareciam (ex.: "Temporário" ao editar um workspace).

## [0.4.0] - 2026-11-09

### Adicionado
- Bloqueador de anúncios e rastreadores (motor do Ghostery; listas EasyList, EasyPrivacy e uBlock), com interruptores separados.
- Regras em camadas: padrão global → workspace → site (dentro do workspace) → aba. Ex.: liberar rastreadores do Outlook só no workspace do Trabalho. Ajuste no escudo da barra de endereço e no diálogo do workspace; "Pausar proteção nesta aba" vale até a aba fechar.
- Filtros cosméticos (escondem os espaços de anúncio, inclusive os que aparecem depois) e scriptlets do uBlock (ex.: anúncios do YouTube), seguindo o mesmo interruptor "anúncios".
- Escudo na barra de endereço: mostra a proteção do domínio (verde = anúncios e rastreadores bloqueados, amarelo = parcial, tracejado = liberado) e quantos itens foram bloqueados; o clique abre um menu para bloquear/liberar anúncios e rastreadores naquele domínio (sobrescrevendo o padrão; cookies de terceiros e limpeza de links em "Mais proteções"), voltar ao padrão ou pausar só na aba.
- A engrenagem ao lado do endereço agora mostra só as permissões do site, num menu como o do escudo (destacada quando o site tem alguma permissão definida). A barra que abria embaixo foi removida.
- Cookies de terceiros bloqueados (não são enviados nem gravados), tratando como uma parte só os sites da mesma empresa que dependem uns dos outros para login (Microsoft: Outlook/Office/Teams/login; Google: contas/Gmail/YouTube). Liberável por site no escudo (Mais proteções).
- Limpeza de links: parâmetros de rastreamento (`utm_*`, `fbclid`, `gclid`, `msclkid`…) são removidos ao abrir uma página.
- Configurações (⚙ na barra lateral): DNS — modo e endereço DoH (ex.: Cloudflare Zero Trust Gateway), aplicado na hora, com botão "Testar" — e padrões globais de privacidade.
- Workspace temporário: logins e dados só na memória, nada gravado no disco; apagado ao fechar o Apollo.
- Listas embutidas no app e atualizadas semanalmente em segundo plano (thread separada), direto das listas públicas — sem conta e sem telemetria.

## [0.3.0] - 2026-11-09

### Adicionado
- Logins que dependem de cookies de sessão (Microsoft/Outlook, SSO de empresa e faculdade) continuam ativos depois de fechar e abrir o Apollo. Os cookies ficam cifrados com o chaveiro do sistema; sem chaveiro, não são salvos.
- Voltar/avançar e a posição de rolagem de cada aba são restaurados ao reabrir.
- Ctrl+Shift+T reabre a última aba fechada, no mesmo lugar e com o histórico.
- Tamanho, posição e estado maximizado da janela são lembrados (se o monitor sumiu, a janela abre centralizada).
- Arrastar abas para reordenar.
- Abas fixadas: ficam no começo, compactas (só o ícone).
- Grupos de abas com nome e cor: recolher/expandir clicando no chip (recolhido mostra a quantidade, ex.: "Faculdade (3)"), arrastar abas para dentro/fora, desagrupar, fechar grupo. Abas abertas a partir de uma aba do grupo entram no grupo.
- Hibernação: abas paradas além do tempo do workspace (padrão 30 min; ajustável ou "Nunca" no diálogo do workspace) liberam a memória e recarregam ao clicar, com histórico e rolagem. Nunca hibernam: a aba na tela, as marcadas como "sempre ativa", as tocando áudio/vídeo e as com formulário não enviado. Fixadas hibernam normalmente.
- "Hibernar agora" e "Hibernar outras abas" no menu da aba.
- Monitor de memória (Shift+Esc ou ▤ na barra): total, navegador/GPU e cada aba de todos os workspaces, com botão para hibernar e clique para ir até a aba. Limite de memória opcional: acima dele, as abas menos usadas hibernam. Só mede enquanto aberto.
- Menu do botão direito na aba: nova aba à direita, recarregar, duplicar (com histórico), fixar, manter sempre ativa, grupos, fechar outras / à direita, reabrir aba fechada.

### Corrigido
- Escolher DNS "Desligado" com o Apollo aberto não desfazia o DNS sobre HTTPS até reiniciar.
- Com um grupo recolhido, a aba nova (inclusive a criada ao recolher o grupo quando não havia outras abas) nascia dentro do grupo. Agora nasce fora, depois dele; "Nova aba no grupo" expande o grupo e cria dentro.
- Ao ir para uma aba vazia, a barra de endereço continuava mostrando a URL da aba anterior.
- Navegar logo ao abrir o Apollo, antes de a sessão terminar de ser restaurada, era desfeito (a aba voltava para a página anterior).

## [0.2.0] - 2026-11-09

### Adicionado
- Página inicial própria (`apollo://home`): relógio, data e pesquisa, sem carregar nada externo.
- Permissões negadas por padrão: câmera, microfone, localização etc. pedem autorização numa barra, e a decisão é lembrada por site e por workspace.
- Painel de permissões do site (⚙ ao lado da barra de endereço), incluindo liberar notificações.
- Página de erro quando um site não carrega (antes a aba ficava em branco).
- Cabeçalho Global Privacy Control (`Sec-GPC: 1`) em todas as requisições.
- Proteções do binário (fuses): cookies cifrados no disco, sem execução como Node, sem injeção via `NODE_OPTIONS`/`--inspect`.

### Alterado
- Primeira execução começa com um único workspace ("Principal") na página inicial, em vez de três workspaces abrindo o Outlook. Workspaces existentes são mantidos.
- Desenvolvimento (`npm start`) usa um perfil separado (`apollo-dev`), sem tocar nos logins do app instalado.
- Nova base em TypeScript: o processo principal controla as abas (`WebContentsView`); a interface não tem mais nenhum privilégio.
- Workspaces, abas e permissões agora ficam num banco SQLite. O `state.json` da v0.1.0 é migrado automaticamente na primeira abertura, mantendo workspaces e logins (backup em `state.json.migrated`).
- Abas só carregam ao serem abertas: iniciar o navegador carrega apenas a aba ativa.
- Apenas uma janela do Apollo por perfil; abrir de novo foca a existente.

### Corrigido
- Fechar aba ou trocar de workspace exigia dois cliques quando a barra de endereço estava focada (ex.: em uma aba nova).
- Barra de endereço: `localhost:3000` e `dominio.com:8443` não abriam; endereços IP (ex.: `192.168.0.1`) iam para a pesquisa; textos como `c++: dúvida` não pesquisavam.
- Um `state.json` corrompido impedia o Apollo de abrir.
- Ao recusar um banco de uma versão mais nova, o arquivo ficava aberto (no Windows, travado).
- A validação de comandos da interface aceitava tipos de permissão inválidos (ex.: `toString`).

### Interno
- Testes unitários (Vitest) e de integração com o app real, rodando no CI e obrigatórios no release.

## [0.1.0] - 2026-11-09

Primeira versão: protótipo para validar a base. Ainda não recomendado para uso diário.

### Adicionado
- Workspaces com sessão isolada (cookies, storage e logins próprios por workspace).
- Abas por workspace, barra de endereço e atalhos (Ctrl+T/W/L/R, Ctrl+Tab, Ctrl+1–9).
- Popups de login (SSO/OAuth) abrem na sessão do workspace de origem.
- Widevine (DRM) via castLabs ECS.
- Decodificação de vídeo por hardware no Linux (VA-API).
- DNS sobre HTTPS (Cloudflare Zero Trust Gateway configurável em `settings.json`).
- `npm run diagnose`: validação técnica da máquina.
- Atualização automática com confirmação do usuário (AppImage e instalador do Windows).
- Builds para Linux (AppImage, tar.gz) e Windows (NSIS, zip), com CI e release automáticos.
