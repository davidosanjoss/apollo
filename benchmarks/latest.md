## Desempenho — v1.2.3 (bcb46de)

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
