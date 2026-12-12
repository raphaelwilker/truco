# Pendências para o plano da Fase 2 (sala privada via socket.io)

Origem: revisões finais da Fase 1 (code review e clean-code). Nada aqui bloqueia a Fase 1.

## Obrigatórias antes de ligar o servidor
- **Sorteio previsível:** `dealHand`/`startHand` derivam o baralho de uma semente de 32 bits (`seed + handNumber`). Injetar um `Rng` ou um baralho já embaralhado; o servidor usa aleatoriedade criptográfica, os testes seguem com semente.
- **Validação de entrada no servidor:** checar o formato das ações em tempo de execução; amarrar o assento ao socket (hoje `decideEleven` não valida `action.seat`); `nextHand` é do servidor, nunca do jogador; `fold` também precisa ser validado no servidor (assento do socket, mão normal, sem aposta pendente, uma vez por mão) e seu evento `folded` nunca leva cartas.
- **Resposta a toda ação enviada:** `GameTransport.send` precisa de ack/rejeição, senão a interface trava (`awaitingUpdate`). Trocar a comparação `JSON.stringify` com `view.legal` por `isLegal`/`sameAction` exportado pelo motor.
- **Perspectiva de assento:** a interface assume humano = assento 0 e dupla 0 (TableScene, HandView, animations, EndScene, SeatBadge, layout). Criar `screenSeat(seat, viewerSeat)` e tirar "nossa dupla" de `view.seat % 2`.
- **Dupla da mão de onze em um só lugar:** hoje é calculada em `match.ts` e de novo em `filterEvent`; pôr `elevenTeam` no evento `handStarted`.
- Injetar o transporte em `TableScene` (hoje faz `new LocalTransport`); `applyEvent`/`playEvent` com verificação `never`.
- Exportar do motor: `WIN_SCORE`, `STAKE_LADDER`, `teamOf`, `partnerOf`, `sameCard`.

## Refatorações para quando mexer nos arquivos
Dividir `chooseAction`, o caso `play` de `reduce`, `animateHandStarted` e `TableScene.create`; `theme.ts` e tabela de rótulos de aposta; métodos em `TableContext`; durações no contexto e quebra do ciclo Banner/animations; helpers de teste compartilhados; timers falsos nos testes de `EventQueue`; `match-check.mjs` sensível ao parâmetro `?score`.

## Decisões de regra que o autor pode querer revisar
Mão de onze vale 3 e o parceiro fica visível na mão toda; mão de ferro vale 1; quem aceitou ganha o direito de aumentar; pedir truco só na própria vez; qualquer assento da dupla pode responder; vaza empatada é reaberta por quem a abriu; empate entre parceiros no topo dá a vaza à dupla; o placar exibido é limitado a 12.
