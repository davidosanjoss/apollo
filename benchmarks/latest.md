## Desempenho — v1.2.2 (340290f)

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
