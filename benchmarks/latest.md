## Desempenho — v1.2.4 (ed2b5a8)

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
