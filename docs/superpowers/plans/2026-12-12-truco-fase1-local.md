# Truco, Fase 1 (jogo local) Implementation Plan

> Atualização 2026-12-12: o baralho foi reduzido a 24 cartas (Q J K A 2 3). Os trechos abaixo que citam 40 cartas ou os ranks 4 a 7 descrevem o plano original; o código e a spec vigentes usam a ordem nova.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Um jogo completo de Truco 2x2 no navegador, com 1 humano e 3 bots, regras completas e animações em Phaser, sobre um motor de regras compartilhável com o servidor das fases seguintes.

**Architecture:** `packages/engine` é TypeScript puro e determinístico: `reduce(state, action)` devolve novo estado e eventos; `viewFor` entrega só o que cada assento pode ver. `packages/client` (Vite + Phaser) fala com o motor por uma interface `GameTransport`; na fase 1 a implementação é `LocalTransport` (motor e bots no navegador). Na fase 2 uma implementação via socket.io entra no lugar sem mudar a mesa.

**Tech Stack:** TypeScript, npm workspaces, Vitest, Vite, Phaser 3, Playwright (verificação visual).

**Spec:** `docs/superpowers/specs/2026-12-12-truco-design.md`

## Global Constraints

- HTML5, TypeScript, Phaser para renderização, socket.io para multiplayer (fases 2 e 3; não entra aqui).
- Repositório único com três pacotes: `engine`, `client`, `server` (o `server` só nasce no plano da fase 2).
- Jogo: Truco. Baralho de 40 cartas (sem 8, 9 e 10); atualização 2026-12-12: reduzido a 24 cartas (sem 4, 5, 6 e 7).
- Força, da menor para a maior: 4, 5, 6, 7, Q, J, K, A, 2, 3. A manilha é a carta seguinte à vira. Força das manilhas: paus > copas > espadas > ouros.
- Mão vale 1 ponto; truco sobe para 3, 6, 9 e 12. Partida vai até 12 pontos.
- Empate (cangar): 1ª vaza empatada, vence quem ganhar a 2ª; 2ª empatada, vence quem ganhou a 1ª; 3ª empatada, vence quem ganhou a 1ª; todas empatadas, ninguém pontua.
- Mão de onze: a dupla com 11 vê as cartas do parceiro e decide jogar ou correr; correr dá 1 ponto ao adversário; não há aumento. Mão de ferro (11 x 11): ninguém vê as cartas e não há truco.
- Assentos: humano embaixo (assento 0); parceiro em frente (assento 2, "Bot 3"); adversários nos assentos 1 ("Bot 2", direita) e 3 ("Bot 4", esquerda). Dupla = assento % 2.
- O cliente nunca recebe cartas que o assento não pode ver.
- Arte própria (nada extraído do print); estilo: feltro verde sobre madeira, painel lateral com Rodada / Valendo / Total, botões Truco e Correr, ícones de som, ajuda e chat (chat inativo na fase 1).
- Palco 16:9 (1280x720) que escala para a janela.

## Decisões do plano (a spec é omissa; revisar)

- Pedir truco/aumentar só é permitido na vez do jogador; responder pode qualquer assento da dupla que recebeu o pedido (o primeiro que responder vale).
- Quem aceitou ganha o direito de aumentar; quem pediu ou aumentou por último não pode aumentar de novo. Não há pedido acima de 12.
- Correr diante de um pedido: a dupla que pediu ganha o valor anterior ao pedido (truco recusado vale 1).
- Mão de onze jogada vale 3 pontos; o parceiro continua visível durante a mão. Mão de ferro vale 1.
- Vaza empatada: quem abriu a vaza empatada abre a próxima. Primeiro a jogar da primeira mão: assento 0 (o carteador inicial é o assento 3); depois o carteador gira +1.
- Vencer uma partida: placar >= 12 encerra na hora, mesmo no meio de uma mão (por correr).

## Review Focus

1. Mão em que as 3 vazas empatam: ninguém pontua e a próxima mão começa (Task 2 e 5).
2. Pedido de truco inválido (em 12, ou pela dupla que aumentou por último, ou fora da vez): rejeitado sem alterar o estado (Task 4).
3. Placar passando de 12 (11 + 3) ou 12 chegado por correr: um único `matchEnded` e nenhuma ação depois dele é aceita (Task 5).
4. Duplo clique ou ação enviada durante animação: o motor rejeita o repetido e a interface ignora entradas enquanto a fila de eventos roda (Task 4 e 10).
5. Partidas inteiras só de bots nunca travam nem geram ação ilegal, com vira 3 (manilha 4) e mão de ferro incluídas (Task 6).

---

## Shared types (contrato entre tarefas)

Criados na Task 1 em `packages/engine/src/types.ts`; as tarefas seguintes só os consomem.

```ts
type Suit = 'clubs' | 'hearts' | 'spades' | 'diamonds';
type Rank = '4'|'5'|'6'|'7'|'Q'|'J'|'K'|'A'|'2'|'3';
interface Card { rank: Rank; suit: Suit }
type Seat = 0 | 1 | 2 | 3;
type Team = 0 | 1;                       // seat % 2
type Stake = 1 | 3 | 6 | 9 | 12;
interface Play { seat: Seat; card: Card }
type TrickResult = Team | null;           // null = empate
type HandResult = { status: 'pending' } | { status: 'won'; team: Team } | { status: 'draw' };
interface PendingBet { requester: Seat; toTeam: Team; proposed: Stake }
type Special = 'none' | 'eleven' | 'iron';
interface HandState {
  dealer: Seat; vira: Card; manilha: Rank; special: Special;
  hands: Card[][];                        // cartas restantes por assento
  turn: Seat; trickLeader: Seat; trickPlays: Play[]; trickResults: TrickResult[];
  stake: Stake; lastRaiserTeam: Team | null; betsLocked: boolean; pendingBet: PendingBet | null;
  result: HandResult;
}
type Phase = 'elevenDecision' | 'inHand' | 'handOver' | 'matchOver';
interface MatchState {
  seed: number; handNumber: number; scores: [number, number]; dealer: Seat;
  phase: Phase; hand: HandState | null; elevenTeam: Team | null;
  lastHand: { winner: Team | null; points: number; reason: 'tricks' | 'run' | 'elevenRun' } | null;
  winner: Team | null;
}
type Action =
  | { type: 'play'; seat: Seat; card: Card }
  | { type: 'requestBet'; seat: Seat }
  | { type: 'respondBet'; seat: Seat; response: 'accept' | 'raise' | 'run' }
  | { type: 'decideEleven'; seat: Seat; play: boolean }
  | { type: 'nextHand' };
type GameEvent =
  | { type: 'handStarted'; dealer: Seat; vira: Card; manilha: Rank; special: Special; hands: (Card[] | null)[]; scores: [number, number] }
  | { type: 'elevenDecision'; team: Team }
  | { type: 'cardPlayed'; seat: Seat; card: Card }
  | { type: 'trickEnded'; winner: Seat | null }
  | { type: 'betRequested'; seat: Seat; stake: Stake }
  | { type: 'betRaised'; seat: Seat; stake: Stake }
  | { type: 'betAccepted'; stake: Stake }
  | { type: 'handEnded'; winner: Team | null; points: number; reason: 'tricks' | 'run' | 'elevenRun'; scores: [number, number] }
  | { type: 'matchEnded'; winner: Team };
interface PlayerView {
  seat: Seat; phase: Phase; scores: [number, number]; special: Special;
  vira: Card | null; manilha: Rank | null; turn: Seat | null;
  hands: (Card[] | null)[];               // visíveis ao assento; null = oculta (use handSizes)
  handSizes: number[]; table: Play[]; trickResults: TrickResult[];
  stake: Stake; pendingBet: PendingBet | null; legal: Action[]; winner: Team | null;
}
```

## Estrutura de arquivos

- `package.json`, `tsconfig.base.json`, `.gitignore`: workspaces e config comum.
- `packages/engine/src/{types,rng,cards,rules,hand,match,view,bot,index}.ts`: um arquivo por responsabilidade (`hand.ts` cuida de uma mão; `match.ts` de placar, onze/ferro e `reduce`; `view.ts` de `viewFor`/`filterEvent`/`legalActions`; `bot.ts` da decisão dos bots).
- `packages/engine/test/*.test.ts`: um teste por módulo.
- `packages/client/src/{main,layout,eventQueue,transport,localTransport}.ts`, `src/scenes/{BootScene,MenuScene,TableScene}.ts`, `src/ui/*.ts`: lógica sem Phaser (layout, fila, transporte) separada das cenas para ser testável.
- `packages/client/scripts/screenshot.mjs`: captura Playwright para verificação visual.

---

### Task 1: Workspace, tipos, baralho e RNG

**Files:**
- Create: `package.json`, `tsconfig.base.json`, `.gitignore`, `packages/engine/package.json`, `packages/engine/tsconfig.json`, `packages/engine/src/types.ts`, `packages/engine/src/rng.ts`, `packages/engine/src/cards.ts`, `packages/engine/src/index.ts`
- Test: `packages/engine/test/cards.test.ts`

**Interfaces:**
- Produces: tudo de "Shared types"; `type Rng = () => number`; `mulberry32(seed: number): Rng`; `shuffle<T>(items: readonly T[], rng: Rng): T[]` (Fisher-Yates, não muta a entrada); `createDeck(): Card[]`; `manilhaFor(vira: Card): Rank`; `cardStrength(card: Card, manilha: Rank): number` (cartas comuns 0..9 na ordem de força; manilhas 10..13 com ouros < espadas < copas < paus).

- [ ] **Step 1: `git init` na raiz `/home/user/truco`; criar workspaces (`packages/*`), pacote `@truco/engine` com Vitest e `npm test -w @truco/engine` rodando `vitest run`.**
- [ ] **Step 2: Escrever `cards.test.ts` (deve falhar):**
  - `createDeck()` tem 40 cartas únicas e nenhuma com rank 8, 9 ou 10.
  - `manilhaFor({rank:'3',suit:'clubs'}) === '4'` e `manilhaFor({rank:'7',...}) === 'Q'`.
  - Com manilha `'K'`: `cardStrength` de K♦ > `cardStrength` de 3♣; K♣ > K♥ > K♠ > K♦; 3 > 2 > A > J (fora da manilha) e 4 < 5 < 6 < 7 < Q < J.
  - `shuffle(deck, mulberry32(1))` é igual a `shuffle(deck, mulberry32(1))`, difere com seed 2, mantém as mesmas 40 cartas e não muta a entrada.
- [ ] **Step 3: Rodar `npm test -w @truco/engine`; esperar FAIL (módulos inexistentes).**
- [ ] **Step 4: Implementar `types.ts`, `rng.ts`, `cards.ts` e reexportar em `index.ts`.**
- [ ] **Step 5: Rodar os testes; esperar PASS. Commit: `feat(engine): types, deck, rng`.**

### Task 2: Resolução de vaza e resultado da mão

**Files:**
- Create: `packages/engine/src/rules.ts`
- Test: `packages/engine/test/rules.test.ts`

**Interfaces:**
- Consumes: `Play`, `Rank`, `Seat`, `Team`, `TrickResult`, `HandResult`, `cardStrength`.
- Produces: `resolveTrick(plays: Play[], manilha: Rank): Seat | null` (maior força vence; empate no topo devolve `null`, mesmo entre parceiros); `decideHand(results: TrickResult[]): HandResult`.

- [ ] **Step 1: Escrever `rules.test.ts` (deve falhar), tabela para `decideHand` (T0/T1 = dupla, N = empate):**
  - `[]` e `[T0]` → pending.
  - `[T0,T0]` → won 0; `[T1,T1]` → won 1.
  - `[T0,T1]` → pending; `[T0,T1,T1]` → won 1; `[T0,T1,T0]` → won 0.
  - `[N,T1]` → won 1; `[T0,N]` → won 0 (2ª empata, vence a 1ª).
  - `[N,N]` → pending; `[N,N,T1]` → won 1; `[N,N,N]` → draw.
  - `[T0,T1,N]` → won 0 (3ª empata, vence a 1ª).
  - `resolveTrick`: com manilha `'4'`, 4♣ vence 3♠; duas cartas `'3'` (♥ e ♠) → `null`; 4 jogadas, vence o assento da maior.
- [ ] **Step 2: Rodar; esperar FAIL. Step 3: Implementar. Step 4: Rodar; esperar PASS. Commit: `feat(engine): trick and hand outcome rules`.**

### Task 3: Mão sem apostas (distribuir, jogar, terminar)

**Files:**
- Create: `packages/engine/src/hand.ts`
- Test: `packages/engine/test/hand.test.ts`

**Interfaces:**
- Consumes: `shuffle`, `createDeck`, `mulberry32`, `manilhaFor`, `resolveTrick`, `decideHand`, `HandState`, `GameEvent`.
- Produces: `dealHand(dealer: Seat, seed: number, special: Special): HandState` (3 cartas por assento + vira, turn e trickLeader = `(dealer+1)%4`, stake 1, `betsLocked` verdadeiro para `iron`); `playCard(hand: HandState, seat: Seat, card: Card): { hand: HandState; events: GameEvent[] }`, que lança `IllegalActionError` (classe exportada) se não for a vez, a carta não estiver na mão, houver aposta pendente ou a mão tiver acabado. Ao fechar a 4ª jogada emite `trickEnded`, define o próximo a abrir (vencedor, ou quem abriu se empatou) e, se `decideHand` decidiu, deixa `result` preenchido.

- [ ] **Step 1: Escrever `hand.test.ts` (deve falhar):**
  - `dealHand` com mesma seed é idêntico; 12 cartas distintas nas mãos + vira distinta; `turn === (dealer+1)%4`.
  - Vira `3` → `manilha === '4'` (fixar com uma seed que produza vira 3, ou montando o estado manualmente).
  - Jogar fora da vez lança `IllegalActionError`; jogar carta que não está na mão lança; jogar uma carta remove da mão e passa a vez para `(seat+1)%4`.
  - Quatro jogadas emitem `trickEnded` com o assento da maior carta e esse assento abre a próxima vaza.
  - Vaza empatada: `trickEnded.winner === null` e quem abriu abre de novo.
  - Duas vazas da mesma dupla terminam a mão com `result.status === 'won'` e não aceitam novas jogadas.
- [ ] **Step 2: Rodar; FAIL. Step 3: Implementar (estado imutável, copiar antes de alterar). Step 4: PASS. Commit: `feat(engine): hand deal and trick play`.**

### Task 4: Apostas (truco, seis, nove, doze)

**Files:**
- Modify: `packages/engine/src/hand.ts`
- Test: `packages/engine/test/bets.test.ts`

**Interfaces:**
- Consumes: `HandState`, `PendingBet`, `Stake`.
- Produces em `hand.ts`: `requestBet(hand, seat): { hand; events }` (propõe o próximo valor da escada 1→3→6→9→12; só na vez do assento, sem aposta pendente, `betsLocked` falso, mão não terminada, e `lastRaiserTeam !== team(seat)`; senão `IllegalActionError`); `respondBet(hand, seat, response): { hand; events; runWinner?: { team: Team; points: number } }`. `accept` fixa `stake = proposed` e `lastRaiserTeam` = dupla que pediu; `raise` troca o pedido para o próximo valor com `toTeam` invertido (inválido se `proposed === 12`); `run` termina a mão e `runWinner` é a dupla que pediu com o valor anterior ao pedido. Só assentos de `toTeam` podem responder. `playCard` rejeita enquanto houver `pendingBet`.

- [ ] **Step 1: Escrever `bets.test.ts` (deve falhar):**
  - Escada: pedido em 1 propõe 3; aceitar deixa `stake === 3`; a dupla que aceitou pede 6, depois a outra pede 9, depois 12.
  - `requestBet` em stake 12 lança; pela dupla que acabou de aumentar lança; fora da vez lança; com `betsLocked` lança; com pedido pendente lança.
  - `respondBet` por assento da dupla errada lança; `accept` repetido (segundo clique) lança sem alterar o estado.
  - `raise` sobre pedido de 12 lança; `raise` de 3 propõe 6 com `toTeam` invertido.
  - `run` diante de truco (1→3) dá 1 ponto à dupla que pediu; diante de nove (6→9) dá 6.
  - `playCard` com aposta pendente lança.
- [ ] **Step 2: Rodar; FAIL. Step 3: Implementar. Step 4: PASS (rodar toda a suíte). Commit: `feat(engine): betting`.**

### Task 5: Partida, mão de onze/ferro, `reduce`, visões e eventos filtrados

**Files:**
- Create: `packages/engine/src/match.ts`, `packages/engine/src/view.ts`
- Modify: `packages/engine/src/index.ts`
- Test: `packages/engine/test/match.test.ts`, `packages/engine/test/view.test.ts`

**Interfaces:**
- Consumes: Tasks 1 a 4.
- Produces: `createMatch(opts: { seed: number }): { state: MatchState; events: GameEvent[] }` (placar 0x0, carteador inicial 3, já distribui a 1ª mão: `handStarted`); `reduce(state: MatchState, action: Action): { state: MatchState; events: GameEvent[] }` (lança `IllegalActionError` para ação fora de fase ou inválida; após `matchOver` rejeita tudo); `viewFor(state: MatchState, seat: Seat): PlayerView`; `legalActions(state: MatchState, seat: Seat): Action[]`; `filterEvent(event: GameEvent, seat: Seat, state?: MatchState): GameEvent` (em `handStarted`, troca por `null` as mãos que o assento não vê).
- Regras: ao fim da mão soma o `stake` à dupla vencedora (empate soma 0); `handEnded` com `reason` `'tricks'` ou `'run'`; placar >= 12 emite `matchEnded` uma única vez e `phase = 'matchOver'`; senão `phase = 'handOver'` e `nextHand` gira o carteador e distribui. Se uma só dupla está com 11 → `phase = 'elevenDecision'`, `special = 'eleven'`, evento `elevenDecision`; `decideEleven` com `play: true` fixa `stake = 3` e `betsLocked`, com `play: false` dá 1 ponto à outra dupla (`reason: 'elevenRun'`). Se as duas estão com 11 → `special = 'iron'`. Visão: com `special === 'eleven'`, a dupla com 11 vê as cartas do parceiro; em `iron` ninguém vê nada, nem a própria mão.

- [ ] **Step 1: Escrever `match.test.ts` (deve falhar):**
  - Fluxo: criar partida → jogar mão inteira por `reduce` → `handEnded` soma o stake e `phase` fica `handOver`; `nextHand` gira o carteador.
  - Mão com 3 vazas empatadas: nenhum ponto, `handEnded.winner === null`, próxima mão começa.
  - Placar 9 x 0 e mão de 3 pontos vencida → 12; `matchEnded` uma única vez; qualquer ação depois lança.
  - 11 + 3 = 14 também encerra com um único `matchEnded`.
  - Correr em aposta que faz o adversário chegar a 12 encerra a partida.
  - Placar 11 x 5: `phase === 'elevenDecision'`; `decideEleven{play:true}` leva a `inHand` com `stake === 3` e `requestBet` ilegal; `play:false` → 1 ponto ao adversário e `reason: 'elevenRun'`.
  - Placar 11 x 11: `special === 'iron'`, stake 1, `requestBet` ilegal.
  - Ação repetida (dois `play` iguais seguidos) → o 2º lança e o estado não muda.
- [ ] **Step 2: Escrever `view.test.ts` (deve falhar):**
  - `viewFor(state, 1).hands[0]` é `null` e `handSizes[0] === 3`; a própria mão do assento vem preenchida.
  - Em mão de onze, o assento da dupla com 11 vê `hands[parceiro]`; o adversário não.
  - Em `iron`, `hands` inteiro é `null` para o assento 0.
  - `legalActions` na vez do assento lista um `play` por carta e `requestBet` quando permitido; fora da vez só lista `respondBet` se for o caso.
  - `filterEvent` de `handStarted` para o assento 2 não contém as cartas dos assentos 0, 1 e 3.
- [ ] **Step 3: Rodar; FAIL. Step 4: Implementar. Step 5: PASS (suíte toda). Commit: `feat(engine): match flow, views and filtered events`.**

### Task 6: Bots e simulação de partidas completas

**Files:**
- Create: `packages/engine/src/bot.ts`
- Test: `packages/engine/test/bot.test.ts`

**Interfaces:**
- Consumes: `PlayerView`, `Action`, `Rng`.
- Produces: `chooseAction(view: PlayerView, rng: Rng): Action | null` (devolve uma ação de `view.legal` ou `null` se o assento nada tem a fazer). Heurística: ao responder truco aceita com mão forte (soma de força alta ou manilha), aumenta raramente, corre com mão fraca; ao jogar, usa a menor carta que ganha a vaza e, se não ganha, a menor carta; só pede truco com mão forte; em `decideEleven` joga se a mão somada (própria + parceiro) for forte.
- Produces também `simulateMatch(seed: number): { state: MatchState; steps: number }` em `test/helpers.ts`: 4 bots jogam até `matchOver`, enviando `nextHand` automaticamente.

- [ ] **Step 1: Escrever `bot.test.ts` (deve falhar):**
  - `chooseAction` sempre devolve algo contido em `view.legal` ou `null` (checar em estados de várias fases).
  - Bot com a manilha mais forte da mesa joga a menor carta que ganha, não a maior.
  - Simulação: `simulateMatch(seed)` para seeds 1 a 300 sempre termina com `winner` definido, placar de um dos times >= 12, em menos de 2000 passos, sem `IllegalActionError`.
  - Pelo menos uma das seeds simuladas passa por `iron`, uma por `elevenDecision` e uma por empate de 3 vazas (contadores no helper).
- [ ] **Step 2: Rodar; FAIL. Step 3: Implementar. Step 4: PASS. Commit: `feat(engine): bots and full-match simulation`.**

### Task 7: Cliente: Vite, Phaser, palco 16:9, texturas geradas

**Files:**
- Create: `packages/client/{package.json,tsconfig.json,vite.config.ts,index.html}`, `src/main.ts`, `src/layout.ts`, `src/scenes/BootScene.ts`, `src/scenes/TableScene.ts` (esqueleto vazio)
- Test: `packages/client/test/layout.test.ts`

**Interfaces:**
- Consumes: `@truco/engine` (`Card`, `Suit`, `Rank`, `Seat`).
- Produces: `STAGE = { width: 1280, height: 720 }`; `cardTextureKey(card: Card): string` (`card-<rank>-<suit>`) e `CARD_BACK_KEY = 'card-back'`; `seatAnchor(seat: Seat): { x: number; y: number; angle: number }` (0 embaixo, 1 direita, 2 topo, 3 esquerda, coordenadas do palco); `handCardPositions(seat: Seat, count: number): { x: number; y: number; angle: number }[]` (leque centrado no anchor); `tablePlayPosition(seat: Seat): { x: number; y: number }` (carta jogada, perto do centro, na direção do assento). `BootScene` gera as 40 faces + o verso em texturas (Graphics + Text com ♣♥♠♦; vermelho para copas e ouros) e inicia a cena de mesa. Phaser configurado com `Scale.FIT` e `autoCenter`.

- [ ] **Step 1: Criar pacote, instalar `phaser@3`, `vite`, `vitest`; `npm run dev -w @truco/client` abre a página com o canvas.**
- [ ] **Step 2: Escrever `layout.test.ts` (deve falhar):** `seatAnchor(0).y > 600` e `seatAnchor(2).y < 120`; `seatAnchor(1).x > 1000` e `seatAnchor(3).x < 280`; `handCardPositions(0, 3)` tem 3 posições com x estritamente crescente e simétricas em torno de `seatAnchor(0).x`; `tablePlayPosition` fica a menos de 150 px do centro (640, 360) para os 4 assentos e são 4 pontos distintos.
- [ ] **Step 3: Rodar; FAIL. Step 4: Implementar layout e `BootScene`. Step 5: PASS.**
- [ ] **Step 6: Capturar a tela:** `scripts/screenshot.mjs` abre `http://localhost:5173` com Playwright, espera o canvas e salva `/tmp/.../boot.png`; conferir visualmente que as faces das cartas e o verso existem (mostrar uma grade de teste na cena de esqueleto). Commit: `feat(client): vite, phaser stage and generated card textures`.

### Task 8: `GameTransport`, fila de eventos e `LocalTransport`

**Files:**
- Create: `packages/client/src/transport.ts`, `src/eventQueue.ts`, `src/localTransport.ts`
- Test: `packages/client/test/eventQueue.test.ts`, `packages/client/test/localTransport.test.ts`

**Interfaces:**
- Consumes: `createMatch`, `reduce`, `viewFor`, `filterEvent`, `chooseAction`, `mulberry32`.
- Produces: `interface GameTransport { start(): void; send(action: Action): void; onUpdate(cb: (u: { view: PlayerView; events: GameEvent[] }) => void): void }`; `class EventQueue { enqueue(task: () => Promise<void>): void; readonly busy: boolean; onIdle(cb: () => void): void }` (executa tarefas em série); `class LocalTransport implements GameTransport` (`constructor(opts: { seed: number; humanSeat?: Seat; botDelayMs?: number })`, o assento 0 é humano e 1 a 3 são bots; após cada passo entrega `viewFor(state, 0)` + eventos filtrados; agenda a ação do bot da vez com `botDelayMs`; envia `nextHand` sozinho depois de `handEnded` com atraso; ignora e registra ação humana ilegal sem lançar).

- [ ] **Step 1: Escrever `eventQueue.test.ts` (deve falhar):** tarefas rodam em ordem mesmo quando a 1ª demora mais; `busy` é verdadeiro durante a execução e `onIdle` dispara ao esvaziar; uma tarefa que rejeita não bloqueia a fila.
- [ ] **Step 2: Escrever `localTransport.test.ts` (deve falhar), com `botDelayMs: 0` e timers falsos:** `start()` entrega uma atualização com `handStarted` cujo `hands[0]` tem 3 cartas e `hands[1..3]` são `null`; o humano enviando uma jogada ilegal duas vezes não lança e não altera a visão; deixando só bots decidirem e o humano jogar sempre a 1ª carta legal, a partida chega a `matchOver` com `view.winner` definido.
- [ ] **Step 3: Rodar; FAIL. Step 4: Implementar. Step 5: PASS. Commit: `feat(client): transport, event queue and local game`.**

### Task 9: Mesa estática: assentos, mãos, vira, painel e botões

**Files:**
- Modify: `packages/client/src/scenes/TableScene.ts`
- Create: `packages/client/src/ui/{Hud.ts,SeatBadge.ts,ActionButtons.ts,TableBackground.ts}`

**Interfaces:**
- Consumes: `GameTransport`, `PlayerView`, `layout.ts`, texturas da Task 7.
- Produces: `TableScene.render(view: PlayerView): void` (reconstrói a cena estática a partir de uma visão); `Hud.update(view)` mostra "Rodada" (3 marcadores com o resultado de cada vaza), "Valendo" (stake e "ponto(s)") e "Total" (as duas duplas com cores distintas, ex. 1 Pontos / 0 Pontos); `SeatBadge` mostra nome (Juca, Bot 2, Bot 3, Bot 4) e avatar desenhado; `ActionButtons` expõe `setEnabled(truco: boolean, run: boolean)` e eventos `onTruco`/`onRun`. O fundo é madeira desenhada com Graphics e um feltro verde com sombra.

- [ ] **Step 1: Montar `TableBackground` e `TableScene.render` ligados a um `LocalTransport` real; a mão do humano em leque embaixo com cartas viradas para cima, as dos bots viradas para baixo (verso) com a rotação do assento; vira no centro-esquerda; botões Truco e Correr (Correr só habilitado em resposta a aposta).**
- [ ] **Step 2: Capturar a tela com `screenshot.mjs` e comparar com o print de referência: 4 assentos nomeados, 3 cartas por jogador, painel lateral com Rodada / Valendo 1 ponto / Total, botões embaixo à esquerda. Ajustar até a estrutura coincidir. Commit: `feat(client): static table layout`.**

### Task 10: Animações e consumo de eventos

**Files:**
- Create: `packages/client/src/ui/animations.ts`
- Modify: `packages/client/src/scenes/TableScene.ts`

**Interfaces:**
- Consumes: `EventQueue`, `GameEvent`, `layout.ts`.
- Produces: `playEvent(scene: Phaser.Scene, event: GameEvent, ctx: TableContext): Promise<void>` com uma animação por tipo: `handStarted` (embaralha e distribui carta a carta do carteador, vira a vira), `cardPlayed` (voa da mão ao ponto da mesa e gira até a pose final), `trickEnded` (cartas recolhidas para o vencedor e marcador da Rodada atualizado), `handEnded` (placar sobe e "Valendo" volta a 1). Todas devolvem uma Promise resolvida no fim do tween. `TableScene` enfileira cada evento recebido no `EventQueue` e só habilita a entrada do humano quando a fila está ociosa e a visão mais recente tem ação legal para o assento 0.

- [ ] **Step 1: Ligar `onUpdate` → `EventQueue` → `playEvent`; clicar numa carta legal envia `{type:'play', seat:0, card}` e desabilita a entrada até a fila esvaziar (impede duplo clique).**
- [ ] **Step 2: Verificar com Playwright em modo script: iniciar o jogo, clicar a 1ª carta, capturar 3 quadros (início, meio e fim da animação) e confirmar que a carta muda de posição entre os quadros; clicar duas vezes rápido não gera erro no console e só uma carta sai da mão.**
- [ ] **Step 3: Rodar uma mão inteira com `botDelayMs` normal e conferir que a fila nunca fica presa (o jogo chega à mão seguinte). Commit: `feat(client): event-driven animations`.**

### Task 11: Apostas e mão de onze na interface

**Files:**
- Create: `packages/client/src/ui/{BetDialog.ts,ElevenDialog.ts,Banner.ts}`
- Modify: `packages/client/src/scenes/TableScene.ts`, `src/ui/ActionButtons.ts`, `src/ui/animations.ts`

**Interfaces:**
- Consumes: `PlayerView.legal`, `pendingBet`, eventos `betRequested`, `betRaised`, `betAccepted`, `elevenDecision`.
- Produces: o botão Truco muda o rótulo conforme o próximo valor (Truco, Seis, Nove, Doze) e só habilita se `view.legal` contém `requestBet`; `BetDialog` aparece quando o humano precisa responder (Aceitar / Aumentar / Correr, "Aumentar" oculto quando `proposed === 12`) e envia `respondBet`; `ElevenDialog` mostra as cartas do parceiro e envia `decideEleven` (Jogar / Correr); `Banner` anima um selo grande com "TRUCO!", "SEIS!", "NOVE!", "DOZE!" quando um pedido ou aumento acontece (o adversário também), e "Mão de onze" / "Mão de ferro" no início da mão.

- [ ] **Step 1: Implementar os diálogos e o banner, todos consumindo `view.legal` (nunca regras duplicadas no cliente).**
- [ ] **Step 2: Verificar com Playwright usando `seed` fixa que leva a um truco dos bots: o diálogo aparece, "Aceitar" volta ao jogo, "Aumentar" faz o banner do valor seguinte aparecer, e em 12 o botão Aumentar não existe.**
- [ ] **Step 3: Verificar a mão de onze injetando um estado inicial `?score=11-5` aceito apenas em modo dev: o `ElevenDialog` mostra as cartas do parceiro, e "Correr" soma 1 ponto ao adversário.** Commit: `feat(client): betting and eleven-hand UI`.

### Task 12: Menu, fim de partida, som e verificação final

**Files:**
- Create: `packages/client/src/scenes/{MenuScene,EndScene}.ts`, `src/ui/SoundToggle.ts`
- Modify: `packages/client/src/main.ts`, `src/scenes/TableScene.ts`

**Interfaces:**
- Produces: `MenuScene` (título "TRUCO" e botão "Jogar" que inicia uma partida com seed aleatória); `EndScene` (vitória ou derrota, placar final, "Jogar de novo"); ícones de som (liga/desliga a flag global, sem áudio ainda), ajuda (mostra a tabela de força das cartas e a escada de apostas) e chat (desabilitado, com dica "disponível no multiplayer"). Ao receber `matchEnded` a mesa espera a fila esvaziar e vai para `EndScene`.

- [ ] **Step 1: Implementar as cenas e a navegação Menu → Mesa → Fim → Mesa.**
- [ ] **Step 2: Verificar com Playwright, com um modo `?fast=1` que zera atrasos e animações, jogar uma partida inteira clicando sempre a 1ª ação legal; esperar a `EndScene` e capturar a tela final; confirmar zero erros de console.**
- [ ] **Step 3: Rodar `npm test --workspaces` e `npm run build -w @truco/client`; esperar tudo verde e o build sem erros de tipo.**
- [ ] **Step 4: Atualizar `README.md` com como rodar, testar e a estrutura dos pacotes. Commit: `feat(client): menu, end screen and fase 1 complete`.**

---

## Self-review

- **Cobertura da spec (fase 1):** regras do jogo (Tasks 1 a 5), bots (6), arte própria e layout do print (7, 9), animações (10), aumentos de aposta e mão de onze/ferro (4, 5, 11), fim de partida (5, 12), estrutura de pacotes (1, 7), motor compartilhável e `GameTransport` (5, 8). Multiplayer, servidor, sala privada e pareamento ficam para os planos das fases 2 e 3.
- **Consistência de tipos:** todas as tarefas usam os tipos de "Shared types"; `IllegalActionError` nasce na Task 3 e é reutilizada nas Tasks 4 e 5; `legal` vem de `legalActions` (Task 5) e é a única fonte de habilitação de botões (Tasks 10 e 11).
- **Review Focus:** cada uma das 5 linhas tem teste na tarefa dona.
- **Proporção:** o plano traz assinaturas, nomes de teste e valores da spec; os corpos das funções ficam para quem implementa.
