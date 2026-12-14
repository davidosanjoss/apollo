## Desempenho — v1.2.5 (e3e4d48)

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
