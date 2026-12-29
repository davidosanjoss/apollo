## Desempenho — v1.4.0 (3a3343b)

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
