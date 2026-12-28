## Desempenho — v1.3.0 (f66c1bd)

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
