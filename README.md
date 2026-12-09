# ⚔️ Masmorra do Aventureiro — Mini Roguelike 2D

Mini roguelike jogável no navegador, feito com **Canvas 2D + JavaScript puro** (sem dependências, funciona offline). Projeto de portfólio de **Wandrey Warley**.

## Como jogar

| Ação | Teclado / mouse | Celular |
|---|---|---|
| Mover | WASD ou setas | Joystick virtual (canto inferior esquerdo) |
| Atacar | Espaço ou clique no jogo | Botão ⚔️ |
| Pausar | P | Botão ⏸️ |
| Reiniciar | Enter | Botão "Jogar de novo" |

**Objetivo:** derrote todos os inimigos da masmorra para avançar de nível. A cada nível, mais inimigos — e mais fortes e rápidos.

**Itens:**
- 🪙 Moeda: +10 pontos
- ❤️ Coração: +25 de vida
- 💪 Poder: dano dobrado (e +15% de velocidade) por 10 segundos

**Inimigos:**
- 🟢 Slime — lento, vida média
- 🟣 Morcego — rápido, vida baixa
- ⚪ Esqueleto — forte, dano alto

## Como rodar

Basta abrir o arquivo `index.html` no navegador (duplo clique). Não precisa de servidor nem de internet.

## Estrutura

```
roguelike-portfolio/
├── index.html      # página, HUD, telas (menu / nível / game over) e controles de toque
├── css/style.css   # tema de masmorra, HUD, overlays, joystick (responsivo)
├── js/app.js       # jogo completo: mapa procedural, física, IA, combate, partículas, áudio
└── README.md       # este arquivo
```

## O que o jogo tem

- **Mapa procedural:** a cada nível, salas e corredores novos — nenhuma partida é igual.
- **IA dos inimigos:** perseguem o jogador, desviam de paredes e se separam entre si.
- **Combate corpo a corpo:** golpe em arco com empurrão, invulnerabilidade temporária ao levar dano e tremor de câmera.
- **Progressão:** nível, pontos, abates, recorde salvo no navegador (`localStorage`).
- **Visual:** partículas de impacto/morte/coleta, textos flutuantes (+10, −8), minimapa ao vivo, barra de vida, sons sintetizados via WebAudio (com mudo).
- **Responsivo:** funciona no computador e no celular (joystick virtual + botão de ataque).

## Melhorias futuras

- Chefão a cada 5 níveis, com ataque especial.
- Armas diferentes (arco, cajado) e poções.
- Salas especiais: tesouro, armadilha e loja.
- Salvamento de progresso entre sessões e ranking local.
