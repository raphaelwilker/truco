# Truco

Jogo de Truco (baralho de 24 cartas, duplas, até 12 pontos) em HTML5 + TypeScript + Phaser. A fase 1 é local: você (assento 0) joga com o Bot 3 contra o Bot 2 e o Bot 4, tudo no navegador.

## Como rodar

```sh
npm install
npm run dev -w @truco/client      # http://localhost:5173
npm test --workspaces             # motor + cliente (vitest)
npm run build -w @truco/client    # checagem de tipos + build de produção
```

## Jogo em rede (fase 2)

```sh
npm run dev -w @truco/server      # http://localhost:3001 (PORT, CORS_ORIGIN opcionais)
npm run dev -w @truco/client      # http://localhost:5173
```

Na partida online, um humano conectado tem `TURN_TIMEOUT_MS` (padrão 30000 ms; `0` desliga) para jogar ou responder truco/mão de onze; esgotado o prazo, o bot faz uma única jogada por ele e o `update` vem com `timedOutSeat` (o assento).

No cliente, "Criar sala" fala com `VITE_SERVER_URL` (padrão `http://localhost:3001` em dev). Em produção o cliente fica no GitHub Pages e o servidor no Render: veja `render.yaml` e `docs/superpowers/notes/2026-12-13-deploy-fase2.md` (passos manuais). A variável de Actions `SERVER_URL` (https) é obrigatória: sem ela o workflow do Pages falha de propósito.

## Pacotes

- `packages/engine` (`@truco/engine`): regras puras e determinísticas (baralho, vazas, apostas, mão de onze/ferro, partida), bots e `viewFor`/`filterEvent` (o cliente nunca recebe cartas ocultas). Sem dependência de DOM.
- `packages/client` (`@truco/client`): Phaser, cenas Boot/Menu/Table/End, animações por fila de eventos e `GameTransport` (hoje `LocalTransport`, que roda o motor e os bots no navegador).
- `packages/protocol` (`@truco/protocol`): só tipos das mensagens socket.io compartilhadas por client e servidor.
- `packages/server` (`@truco/server`): servidor autoritativo (Node + socket.io, roda via tsx). Salas privadas em memória, bots nas vagas vazias e nas quedas. `GET /healthz` para healthcheck.

## Parâmetros de URL

- `seed=N`: fixa a seed da partida (padrão: aleatória).
- `fast=1`: zera animações e atrasos (para testes).
- `autostart=1`: pula o menu e vai direto para a mesa.
- `score=A-B` (só em modo dev): começa com esse placar; `score=11-11` dá mão de ferro.

`packages/client/scripts/match-check.mjs` joga partidas inteiras com Playwright (servidor dev ligado) clicando sempre a primeira opção legal. Precisa do servidor dev rodando e do Playwright instalado. Com `seed` fixo, "Jogar de novo" repete a mesma distribuição.

## Regras implementadas

- Força das cartas, da menor para a maior: Q J K A 2 3 (o baralho tem 24 cartas: sem 4, 5, 6, 7, 8, 9 e 10). A manilha é a carta seguinte à vira nessa ordem (vira 3 → manilha Q); entre manilhas: paus > copas > espadas > ouros.
- A mão vale 1 ponto; truco sobe para 3, 6, 9 e 12. Vence a partida quem chega a 12 (no meio de uma mão, se for por correr).
- Empate (cangar): 1ª empatada, vence quem ganhar a 2ª; 2ª empatada, vence quem ganhou a 1ª; 3ª empatada, vence quem ganhou a 1ª; tudo empatado, ninguém pontua. Empate entre parceiros não é empate: a dupla vence. Quem abriu a vaza empatada abre a próxima.
- Apostas: só se pede na própria vez; qualquer um da dupla que recebeu responde (aceitar, aumentar ou correr). Quem aceitou ganha o direito de aumentar; quem pediu por último não aumenta de novo; não há pedido acima de 12. Correr dá à dupla que pediu o valor anterior ao pedido.
- Correr (sair da mão): o jogador pode correr a qualquer momento de uma mão normal, não só no truco. Só ele sai: suas cartas somem sem serem reveladas a ninguém e o parceiro joga sozinho pela dupla. Não vale na mão de onze nem na de ferro, nem enquanto há um pedido de aposta aguardando resposta (aí a dupla responde "correr" e a mão acaba). Se os dois da dupla correm, a dupla adversária ganha o valor em jogo.
- Mão de onze: a dupla com 11 vê as cartas do parceiro e decide jogar (vale 3, sem aumento) ou correr (1 ponto ao adversário). Mão de ferro (11 x 11): ninguém vê as cartas, joga-se às cegas, vale 1 e não há truco.
- O primeiro a jogar na primeira mão é o assento 0; o carteador gira a cada mão.

## Roadmap

- Fase 1 (atual): partida local contra bots.
- Fase 2 (implementada): sala privada via socket.io (servidor autoritativo, mesmo motor, novo `GameTransport`).
- Fase 3: pareamento automático.
