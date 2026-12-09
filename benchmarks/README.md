# Benchmark

`npm run bench` compila o Apollo como vai no instalador (minificado, sem o mapa de código) e abre o navegador de verdade (sem janela na tela, perfil
temporário, sem internet: as páginas vêm de um servidor local) para medir o que o usuário sente.
Cada medida repete várias vezes (`BENCH_RUNS`, padrão 5) e vale a mediana. Leva cerca de 1 minuto.

| Medida | O que é |
|---|---|
| Abrir o Apollo (perfil novo) | Do início do processo até a interface responder. |
| Memória parado | Soma da memória de todos os processos 3 s depois de abrir, sem abas de sites. |
| Reabrir com 5 abas salvas | Abrir um perfil que tem 5 abas para restaurar. |
| Carregar página pesada | Página com 1 500 blocos, 20 imagens, script e 20 pedidos de anúncio e rastreador de outro site (passa pelo bloqueador). Tempo da própria página (Navigation Timing). |
| JavaScript na página | Laço fixo de 3 milhões de passos (vê se algo injetado deixa a página lenta). |
| Canvas na página | Desenhar e ler um canvas 60 vezes (passa pela proteção contra impressão digital). |
| Abrir nova aba / Trocar de aba | Do comando até o estado novo chegar à interface. |
| Abrir uma janela sobre a página | Do clique em "novo workspace" até a página atrás aparecer desfocada. |
| Memória com 10 abas pesadas | Memória total com 10 páginas pesadas carregadas. |

## Resultado

- `results/AAAA-MM-DD-vX.Y.Z-commit.json`: todas as amostras, a máquina (processador, núcleos,
  memória, sistema; sem nome nem usuário) e a versão do Electron. Fica no repositório.
- `latest.md`: tabela da última medição, comparada com a medição anterior **na mesma máquina**
  (máquinas diferentes não se comparam). Uma medida piorou se ficou mais de 10% pior **e** a
  diferença passou do ruído dela (ex.: 150 ms para abrir, 10 ms para trocar de aba).

O commit leva `-local` quando havia mudanças não commitadas na hora da medição.

## Nas versões

Antes de cada versão (ver `docs/RELEASING.md`): `npm run bench`, commitar o JSON novo de
`results/` e colar a tabela de `latest.md` no fim da seção da versão no `CHANGELOG.md`, em
`### Desempenho`. Assim as notas da release mostram se a versão deixou o Apollo mais lento.
Se algo piorou, investigar antes de lançar (ou explicar na nota por que vale a pena).
