## Desempenho — v1.2.0 (b4dfff3)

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
