## Desempenho — v1.1.0 (8c2ae9b)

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
