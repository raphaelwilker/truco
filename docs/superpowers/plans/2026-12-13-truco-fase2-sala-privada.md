# Truco Fase 2 (sala privada) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Jogar Truco 2x2 em rede numa sala privada de código curto, com o servidor dono da partida, bots nas vagas vazias e nas quedas, e revanche na mesma sala.

**Architecture:** Novo pacote `packages/server` (Node + socket.io) roda o `@truco/engine` por sala e envia a cada socket só `viewFor` + `filterEvent` do seu assento. Um pacote `packages/protocol` (só tipos) é compartilhado com o client. O client ganha um `NetworkTransport` (mesma interface `GameTransport`) e uma camada de perspectiva que gira os assentos para o jogador ficar sempre embaixo (assento de tela 0, dupla de tela 0), sem mexer no resto da interface.

**Tech Stack:** TypeScript, npm workspaces, vitest, socket.io + socket.io-client, tsx (roda o servidor a partir do TS), Phaser/Vite (client existente).

**Spec:** `docs/superpowers/specs/2026-12-13-truco-fase2-sala-privada-design.md` (e `docs/superpowers/notes/2026-12-12-pendencias-fase2.md`).

## Global Constraints

- Servidor autoritativo: nenhuma carta alheia pode estar em nenhuma mensagem enviada a um socket.
- Entrada por ordem: criador = assento 0; depois 1, 2, 3. Assentos 0 e 2 são uma dupla; 1 e 3, a outra.
- Criador inicia; vagas restantes viram bots; sem entrada depois do início.
- Lobby: quem sai libera o assento, os seguintes sobem uma posição; se sai o criador, o papel vai para o assento mais baixo que sobrou.
- Queda durante a partida: bot joga pelo assento até a pessoa voltar com o **token secreto** da sessão (nunca só por nome).
- Fim da partida: revanche na mesma sala, criador aperta "Jogar de novo"; placar zerado, mesmos assentos e tokens.
- Truco e mão de onze: qualquer humano conectado e que não correu pode responder (vale a primeira resposta). Um assento controlado por bot cuja dupla tem humano conectado só responde após `partnerWaitMs` = 10000 ms; sem humano conectado na dupla responde após `botDelayMs`.
- Código de sala: 4 letras maiúsculas sem vogais (`BCDFGHJKLMNPQRSTVWXZ`), gerado com `crypto.randomInt`; sala sem conexões apagada após 5 minutos.
- Nome do jogador: até 12 caracteres, aparado; vazio vira "Jogador".
- Sorteio das cartas no servidor com aleatoriedade criptográfica (nunca uma semente de 32 bits); testes continuam com semente.
- Salas só em memória. Sem banco, chat, espectadores nem troca de assento.
- Cliente em GitHub Pages (`https://raphaelwilker.github.io`), servidor em outro host: CORS liberado só para essa origem (configurável por `CORS_ORIGIN`) e `PORT` do ambiente.
- Os 58 testes do client e 129 do engine existentes continuam passando; o jogo local contra bots continua funcionando igual.
- Mensagens do jogo ao usuário em português; `git commit` com os trailers `Co-Authored-By` e `Claude-Session` usados no repositório; nunca versionar `*.zip`.

## Review Focus

1. Mensagem malformada ou gigante do socket (não é objeto, `action` com campos extras/tipos errados, nome de 10 000 caracteres): rejeitada com `error`, servidor segue de pé.
2. Ação para outro assento, `nextHand` enviado por jogador, ação fora da vez, ou ação repetida por clique duplo: rejeitada sem alterar a partida, e a interface não fica travada.
3. Dois humanos da mesma dupla respondendo o truco ao mesmo tempo: a segunda resposta é rejeitada com ack de erro e a tela segue normal.
4. Entrar em sala inexistente, cheia ou já iniciada; reconectar com token errado ou de sala que já foi apagada (servidor reiniciou): mensagem clara em português, volta ao menu.
5. Mesma pessoa aberta em duas abas com o mesmo token: a conexão nova assume e a antiga é desconectada, nunca duas ao mesmo tempo no assento.

---

### Task 1: Engine — pendências obrigatórias (ajudantes, validação, sorteio injetável)

**Files:**
- Modify: `packages/engine/src/{types,hand,match,view,rules,index}.ts`
- Create: `packages/engine/src/validate.ts`, `packages/engine/src/shuffler.ts`
- Test: `packages/engine/test/validate.test.ts`, `packages/engine/test/shuffler.test.ts`, ajustes em `match.test.ts`/`view.test.ts`

**Interfaces:**
- Produces (exportados por `@truco/engine`):
  - `WIN_SCORE: 12`, `STAKE_LADDER: readonly Stake[]`, `partnerOf(seat: Seat): Seat`, `sameCard(a: Card, b: Card): boolean`
  - `type PlayerAction = Exclude<Action, { type: 'nextHand' }>`
  - `parseAction(raw: unknown): PlayerAction | null` (exige formato exato, sem campos extras; `nextHand` → `null`; assento 0..3 inteiro; carta com rank/suit válidos; `slot` inteiro 0..2)
  - `isLegal(legal: readonly Action[], action: Action): boolean`
  - `type Shuffler = (deck: readonly Card[]) => Card[]`; `seededShuffler(seed: number): Shuffler`
  - `createMatch(opts: { seed: number; initialScores?: [number, number]; shuffler?: Shuffler })` e `reduce(state, action, deps?: { shuffler?: Shuffler })`: com `shuffler` informado, cada mão (incluindo as dadas por `nextHand`) usa-o em vez da semente; sem ele, comportamento idêntico ao atual.
  - Evento `handStarted` ganha `elevenTeam: Team | null`; `filterEvent` e `startHand` usam esse campo (um só lugar).

- [ ] **Step 1: Escrever testes que falham**
  - `validate.test.ts`: `parseAction({type:'play',seat:1,card:{rank:'3',suit:'clubs'}})` devolve a ação; devolve `null` para: `null`, `'x'`, `{type:'nextHand'}`, `{type:'play',seat:4,...}`, `seat:'1'`, carta `{rank:'4',suit:'clubs'}`, `playBlind` com `slot:3`, objeto com campo extra `{type:'requestBet',seat:0,x:1}`. `isLegal` aceita ação igual (comparação estrutural por `sameCard`) e recusa a de outro assento.
  - `shuffler.test.ts`: um `Shuffler` que inverte o baralho faz `createMatch` e depois `reduce(nextHand)` darem mãos derivadas dele (primeira mão de `shuffler` ≠ mão com semente); sem `shuffler` os testes existentes de `match.test.ts` continuam idênticos; `seededShuffler(7)` é determinístico.
  - `match.test.ts`: o evento `handStarted` da mão de onze tem `elevenTeam` igual ao time com 11; `view.test.ts`: `filterEvent` não recalcula (usa o campo).
- [ ] **Step 2: Rodar `npm test -w @truco/engine` e ver falhar.**
- [ ] **Step 3: Implementar** as assinaturas acima. `dealHand` passa a receber o baralho já embaralhado (ou o `Shuffler`); `startHand`/`reduce` propagam `deps`. Constantes e `partnerOf`/`sameCard` movidos para onde já estão duplicados e exportados por `index.ts`; trocar usos soltos de `% 2`/`(seat+2)%4` no engine por `teamOf`/`partnerOf`.
- [ ] **Step 4: Rodar `npm test --workspaces` e `npx tsc --noEmit -p packages/client`: tudo verde (58 + 129 + novos).**
- [ ] **Step 5: Commit** `engine: validação de ações, sorteio injetável, elevenTeam no evento`.

---

### Task 2: Pacotes `protocol` e `server` — sala (modelo puro)

**Files:**
- Create: `packages/protocol/{package.json,src/index.ts}`
- Create: `packages/server/{package.json,tsconfig.json,vitest.config.ts,src/rooms/Room.ts,src/rooms/RoomRegistry.ts,src/rooms/roomCode.ts}`
- Test: `packages/server/test/room.test.ts`, `packages/server/test/registry.test.ts`

**Interfaces:**
- `@truco/protocol` (só tipos, sem dependências): 
  - `type Ack<T = {}> = ({ ok: true } & T) | { ok: false; reason: string }`
  - `interface RoomSeatInfo { seat: Seat; name: string; kind: 'human' | 'bot' | 'empty'; connected: boolean }`
  - `interface RoomSnapshot { code: string; phase: 'lobby' | 'playing' | 'finished'; creatorSeat: Seat; seats: RoomSeatInfo[] }`
  - `interface ClientToServerEvents { createRoom(p: {name: string}, ack: (a: Ack<{code:string;token:string;seat:Seat}>) => void): void; joinRoom(p: {code: string; name: string}, ack: …same…): void; rejoin(p: {code: string; token: string}, ack: (a: Ack<{seat:Seat}>) => void): void; leaveRoom(ack?: (a: Ack) => void): void; startMatch(ack: (a: Ack) => void): void; rematch(ack: (a: Ack) => void): void; action(p: {action: unknown}, ack: (a: Ack) => void): void }`
  - `interface ServerToClientEvents { roomState(s: RoomSnapshot): void; update(u: { view: PlayerView; events: GameEvent[] }): void }`
- `Room` (em `packages/server/src/rooms/Room.ts`):
  - `constructor(code: string)`; `phase`; `snapshot(): RoomSnapshot`
  - `join(name: string, newToken: () => string): { seat: Seat; token: string } | { error: string }` (primeiro a entrar vira criador/assento 0; erro se sala cheia ou `phase !== 'lobby'`)
  - `leaveLobby(token: string): void` (sobe quem vinha depois; repassa criador)
  - `markConnected(token: string, connected: boolean): Seat | null`
  - `seatOf(token: string): Seat | null`; `creatorToken(): string | null`
  - `begin(token: string): { ok: true } | { error: string }` (só o criador; vagas `empty` viram `bot`; `phase = 'playing'`)
  - `finish(): void`; `restart(token: string): { ok: true } | { error: string }` (só o criador, só em `finished`)
  - `isIdle(): boolean` (nenhum humano conectado)
- `RoomRegistry`: `new RoomRegistry(deps: { randomCode: () => string; now: () => number; ttlMs: number })`; `create(): Room`; `get(code: string): Room | undefined` (código normalizado para maiúsculas); `sweep(): string[]` (apaga salas ociosas há mais de `ttlMs` e devolve os códigos).
- `roomCode.ts`: `generateRoomCode(randomInt?: (max: number) => number): string` com o alfabeto das Global Constraints.

- [ ] **Step 1: Testes que falham** (`room.test.ts`): entrar 4 vezes dá assentos 0,1,2,3 e o 5º recebe erro; entrar após `begin` recebe erro; `begin` por não criador recusado; com 2 humanos, `begin` deixa os assentos 2 e 3 como `bot`; `leaveLobby` do assento 1 com 3 pessoas faz a do 2 virar 1 e a do 3 virar 2 e o próximo a entrar assumir o 3; criador saindo passa o papel ao assento 0 que sobrou; `restart` só em `finished` e só pelo criador; `markConnected` com token desconhecido devolve `null`; nome vira ≤12 caracteres e vazio vira `"Jogador"`. `registry.test.ts`: `get('abcd')` acha a sala `ABCD`; `sweep` apaga sala ociosa por mais de `ttlMs` e mantém a que tem alguém conectado; `generateRoomCode` produz 4 letras do alfabeto e nunca vogal.
- [ ] **Step 2: Rodar `npm test -w @truco/server` e ver falhar.**
- [ ] **Step 3: Implementar** (workspace novo entra em `package.json` raiz automaticamente por `packages/*`; `npm install` para ligar). Tokens: `Room` nunca os devolve em `snapshot()`.
- [ ] **Step 4: Rodar os testes: passam.**
- [ ] **Step 5: Commit** `server: pacotes protocol e server com modelo de sala`.

---

### Task 3: `MatchRunner` — a partida no servidor

**Files:**
- Create: `packages/server/src/game/MatchRunner.ts`, `packages/server/src/game/scheduler.ts`, `packages/server/src/game/cryptoShuffler.ts`
- Test: `packages/server/test/matchRunner.test.ts`, `packages/server/test/cryptoShuffler.test.ts`

**Interfaces:**
- Consumes: `createMatch`, `reduce`, `viewFor`, `filterEvent`, `chooseAction`, `parseAction`, `isLegal`, `Shuffler`, `mulberry32` do engine (Task 1).
- Produces:
  - `interface Scheduler { setTimeout(fn: () => void, ms: number): () => void }` (devolve função de cancelar); `realScheduler`; `FakeScheduler` em `test/` com `advance(ms)`.
  - `cryptoShuffler(): Shuffler` — Fisher-Yates com `crypto.randomInt`.
  - `interface RunnerOptions { shuffler: Shuffler; scheduler: Scheduler; botRng: Rng; botDelayMs: number; partnerWaitMs: number; nextHandDelayMs: number; isHuman(seat: Seat): boolean; isConnected(seat: Seat): boolean; emit(seat: Seat, update: { view: PlayerView; events: GameEvent[] }): void }`
  - `class MatchRunner { constructor(opts: RunnerOptions); start(): void; submit(seat: Seat, raw: unknown): { ok: true } | { ok: false; reason: string }; connectionChanged(seat: Seat): void; viewFor(seat: Seat): PlayerView; restart(): void; stop(): void; readonly phase: Phase }`
  - Regras: `submit` usa `parseAction` e exige `action.seat === seat` e `isLegal(viewFor(seat).legal, action)`; a segunda resposta a uma aposta já resolvida volta `{ok:false, reason}`. Cada ação aplicada emite para os 4 assentos `{ view: viewFor(s), events: events.map(e => filterEvent(e, s)) }`. Passos automáticos: `nextHand` após `nextHandDelayMs`; vez de assento de bot ou de humano desconectado após `botDelayMs`; resposta de aposta/onze pela regra das Global Constraints (`partnerWaitMs` x `botDelayMs`). `connectionChanged` reavalia e reagenda. `restart()` recria a partida (placar zerado) e emite `handStarted` a todos. Bots nunca correm (como na fase 1).

- [ ] **Step 1: Testes que falham** (com `FakeScheduler`, `shuffler` fixo e `botRng` com semente): (a) `submit` de ação de outro assento, de `{type:'nextHand'}`, de lixo (`42`) e de ação fora da vez → `ok:false`, estado inalterado; (b) **nenhuma carta alheia vaza**: percorrer uma partida inteira de 4 assentos (humanos 0 e 2, bots 1 e 3) e verificar em todos os `emit` que, exceto o `handStarted`/`view.hands` do próprio assento (e o parceiro na mão de onze do time com 11), nenhuma carta de mão de outro assento aparece em `view.hands`, `events` ou `view.legal`; (c) assento 1 (humano) desconectado: após `botDelayMs` o bot joga sua vez; `connectionChanged` ao voltar faz o humano jogar de novo; (d) truco pedido ao time 0 com humano conectado no assento 0 e bot no 2: ninguém responde antes de 10 000 ms; aos 10 000 ms o bot responde; com o assento 0 respondendo antes, o bot não responde; (e) dois humanos no time: a segunda resposta devolve `ok:false`; (f) time sem humano conectado: bot responde após `botDelayMs`; (g) `restart()` zera placar e emite nova mão; (h) fim da partida deixa `phase === 'matchOver'` e para os timers; `stop()` cancela todos os timers pendentes. `cryptoShuffler`: devolve 24 cartas distintas e duas chamadas seguidas diferem (probabilidade desprezível de igualdade).
- [ ] **Step 2: Rodar e ver falhar.**
- [ ] **Step 3: Implementar** `MatchRunner` extraindo a lógica de agendamento de `packages/client/src/localTransport.ts` (consulte-a: `schedule`, `botStep`, resposta da dupla), mas com várias regras de humano/bot por assento em vez de um único humano. Não alterar o `LocalTransport` nesta tarefa.
- [ ] **Step 4: Rodar `npm test -w @truco/server`: passa.**
- [ ] **Step 5: Commit** `server: MatchRunner com bots, quedas e resposta de aposta`.

---

### Task 4: Camada de socket.io do servidor

**Files:**
- Create: `packages/server/src/net/createServer.ts`, `packages/server/src/net/gameServer.ts`, `packages/server/src/main.ts`
- Modify: `packages/server/package.json` (scripts `start`: `tsx src/main.ts`, `dev`, `test`)
- Test: `packages/server/test/integration.test.ts`

**Interfaces:**
- Consumes: `Room`, `RoomRegistry` (Task 2), `MatchRunner`, `realScheduler`, `cryptoShuffler` (Task 3), tipos de `@truco/protocol`.
- Produces:
  - `createGameServer(opts: { port: number; corsOrigin: string | string[]; scheduler?: Scheduler; botDelayMs?: number; partnerWaitMs?: number; nextHandDelayMs?: number; roomTtlMs?: number; shuffler?: Shuffler }): { port: number; close(): Promise<void> }` (porta `0` escolhe uma livre; `GET /healthz` devolve 200 `ok`).
  - `main.ts` lê `PORT` (padrão 3001) e `CORS_ORIGIN` (padrão `https://raphaelwilker.github.io,http://localhost:5173`).
- Comportamento: cada socket mapeia para `{code, token}` após `createRoom`/`joinRoom`/`rejoin`; entrar na sala (`socket.join(code)`) e enviar `roomState` a todos a cada mudança; `startMatch` cria o `MatchRunner` da sala e emite `update` a cada assento; `rejoin` com token válido substitui a conexão antiga (a antiga recebe `disconnect` forçado), marca conectado, chama `runner.connectionChanged` e envia a visão atual completa como `update` (sem eventos); `disconnect` marca desconectado (no lobby chama `leaveLobby`); `rematch` → `room.restart` + `runner.restart`; fim da partida muda a sala para `finished` quando o runner chega a `matchOver`. Validação: payloads que não são objeto, `name`/`code`/`token` que não são string, ou `name` > 100 caracteres → `ack({ok:false, reason})`; limite de 40 mensagens `action` por segundo por socket (excedeu → `ack` de erro, sem derrubar). `maxHttpBufferSize` 10 kB.

- [ ] **Step 1: Testes de integração que falham** (servidor real em porta 0 com `socket.io-client`, `botDelayMs: 0`, `nextHandDelayMs: 0`, `shuffler` de teste): (a) criar sala, 3 clientes entram e recebem assentos 1, 2, 3; 5º recebe `{ok:false}`; sala inexistente → erro; (b) criador inicia com 2 humanos → os assentos 2 e 3 jogam como bots e a partida chega a `matchOver` com os dois clientes só enviando ações legais lidas de `view.legal`; (c) **nenhum socket recebe carta de outro assento** (varrer todos os `update` recebidos); (d) `rejoin` com token certo devolve `update` com `view.seat` correto; token errado e código inexistente → `{ok:false}`; (e) duas conexões com o mesmo token: a primeira é desconectada e só a nova recebe `update`; (f) `action` malformada (`'x'`, `{}`, ação de outro assento, `nextHand`) → `ack` de erro e o servidor continua respondendo; (g) criador desconecta no lobby → `roomState` mostra novo criador; (h) `rematch` por não criador recusado, pelo criador recomeça com placar 0x0; (i) `GET /healthz` = 200; (j) `createRoom` com nome de 10 000 caracteres → erro.
- [ ] **Step 2: Rodar e ver falhar.**
- [ ] **Step 3: Implementar.** Mapeamento socket→sala/token só em memória do servidor; nunca enviar token a quem não é dono.
- [ ] **Step 4: Rodar `npm test -w @truco/server`: passa.**
- [ ] **Step 5: Commit** `server: socket.io com salas, rejoin, revanche e validação`.

---

### Task 5: Client — camada de perspectiva

**Files:**
- Create: `packages/client/src/perspective.ts`
- Test: `packages/client/test/perspective.test.ts`

**Interfaces:**
- Consumes: tipos e `viewFor`/`reduce`/`createMatch` do engine.
- Produces:
  - `screenSeat(seat: Seat, viewer: Seat): Seat` = `(seat - viewer + 4) % 4`; `serverSeat(screen: Seat, viewer: Seat): Seat`
  - `screenTeam(team: Team, viewer: Seat): Team` = `(team + viewer) % 2` (a dupla de quem olha vira a dupla 0)
  - `viewToScreen(view: PlayerView): PlayerView` (usa `view.seat` como quem olha; devolve `seat: 0`; gira todo array indexado por assento — `hands`, `handSizes`, `folded` —, `turn`, `table[].seat`, `pendingBet.requester/toTeam`, `legal[].seat`, e inverte `scores`, `trickResults` e `winner` quando `viewer` é ímpar)
  - `eventToScreen(event: GameEvent, viewer: Seat): GameEvent` (todos os tipos, com `never` exaustivo; `dealer`, `hands`, `scores`, `team`, `winner`)
  - `actionToServer(action: Action, viewer: Seat): Action` (leva uma ação de tela de volta a assentos do servidor)

- [ ] **Step 1: Testes que falham:** para `viewer` 0 a saída é igual à entrada; para cada `viewer` 0..3 e 30 sementes, ao longo de uma partida simulada com `chooseAction`: `viewToScreen(viewFor(s, v))` tem `seat 0`, `hands[0]` igual à mão real do viewer, `scores[0]` igual ao placar da dupla do viewer, `legal` contém só ações de `seat 0`; `actionToServer(a, v)` de cada ação legal de tela é igual a uma ação de `viewFor(s, v).legal` (ida e volta); `eventToScreen` de `cardPlayed` do assento do viewer fica no assento 0; `handEnded.winner` e `matchEnded.winner` valem 0 quando a dupla do viewer vence.
- [ ] **Step 2: Rodar `npm test -w @truco/client` e ver falhar.**
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Rodar: passa.**
- [ ] **Step 5: Commit** `client: camada de perspectiva de assento`.

---

### Task 6: Client — `NetworkTransport`, ack e transporte injetado

**Files:**
- Modify: `packages/client/package.json` (dependência `socket.io-client`, `@truco/protocol`), `packages/client/src/transport.ts`, `packages/client/src/localTransport.ts`, `packages/client/src/scenes/TableScene.ts`
- Create: `packages/client/src/network/{NetworkSession.ts,NetworkTransport.ts,serverUrl.ts,storedSession.ts}`
- Test: `packages/client/test/networkTransport.test.ts`, ajuste em `localTransport.test.ts`

**Interfaces:**
- `GameTransport.send(action: Action): Promise<SendResult>` com `type SendResult = { ok: true } | { ok: false; reason: string }`. `LocalTransport.send` devolve `{ok:true}` ou `{ok:false, reason:'ação ilegal'}`; passa a usar `isLegal` do engine no lugar de `JSON.stringify`.
- `serverUrl(): string` lê `import.meta.env.VITE_SERVER_URL`, padrão `http://localhost:3001` em dev.
- `storedSession.ts`: `loadSession(): { code: string; token: string; name: string } | null`, `saveSession(s)`, `clearSession()` (`localStorage`, chave `truco.session`, com `try/catch`).
- `NetworkSession`: `connect(): Promise<void>`; `createRoom(name): Promise<Ack<{code,token,seat}>>`; `joinRoom(code, name)`; `rejoin(code, token)`; `startMatch()`; `rematch()`; `leave()` (desconecta e limpa a sessão guardada); `onRoomState(cb)`; `onUpdate(cb)`; `onDisconnect(cb)`; `seat: Seat | null`; `transport(): NetworkTransport`.
- `NetworkTransport implements GameTransport`: recebe `update` do servidor, converte com `viewToScreen`/`eventToScreen` (Task 5) antes de entregar; `send(action)` converte com `actionToServer` e devolve o ack do servidor (`{ok:false, reason}` em erro ou timeout de 5 s); `stop()` só solta ouvintes (a conexão pertence à `NetworkSession`).
- `TableScene` recebe dados `{ mode: 'local'; seed?: number } | { mode: 'online'; transport: GameTransport; names: string[]; bots: boolean[]; session: NetworkSession }` (em ordem de **tela**) e para de criar `LocalTransport` por conta própria fora do modo local; `awaitingUpdate` volta a `false` quando `send` devolve `{ok:false}`.

- [ ] **Step 1: Testes que falham:** `networkTransport.test.ts` com um socket falso: um `update` com assento 1 como viewer chega à tela com `view.seat === 0`; `send` de ação de tela vira ação de servidor e o `Promise` resolve com o ack; ack `{ok:false}` resolve com `ok:false`; sem resposta em 5 s (timers falsos) resolve `ok:false`; `stop()` impede novas entregas. `localTransport.test.ts`: `send` ilegal devolve `ok:false`.
- [ ] **Step 2: Rodar e ver falhar.**
- [ ] **Step 3: Implementar.** Em `TableScene`, o `.catch`/rejeição nunca deixa a entrada travada (ver comentário "Never leave input locked" já existente).
- [ ] **Step 4: Rodar `npm test --workspaces`, `npm run build -w @truco/client`: verde.**
- [ ] **Step 5: Commit** `client: NetworkTransport, ack de ações e transporte injetado`.

---

### Task 7: Client — telas de sala, nomes e revanche

**Files:**
- Create: `packages/client/src/scenes/LobbyScene.ts`
- Modify: `packages/client/src/scenes/{MenuScene,TableScene,EndScene}.ts`, `packages/client/src/ui/{SeatBadge,dialogs,animations}.ts`, `packages/client/src/main.ts`
- Test: `packages/client/test/seatNames.test.ts` (função pura de nomes/rodízio) + roteiro Playwright em `packages/client/scripts/online-check.mjs`

**Interfaces:**
- Consumes: `NetworkSession`, `loadSession`, perspectiva (Tasks 5–6), `RoomSnapshot`.
- Produces:
  - `seatDisplay(snapshot: RoomSnapshot, viewer: Seat): { names: string[]; bots: boolean[] }` em ordem de tela (nome do humano; `Bot N` para bot, onde `N` = assento do servidor + 1), em `packages/client/src/ui/seatNames.ts`.
  - `SeatBadge` recebe `{ name: string; isBot: boolean }` em vez de ler a constante `SEAT_NAMES`; o modo local passa `Juca/Bot 2/Bot 3/Bot 4` como hoje. `dialogs.ts` e `EndScene` usam os nomes recebidos (texto de vitória: "Você e <parceiro> venceram…" / "<A> e <B> venceram…").
  - Menu: botões "Jogar" (local, igual), "Criar sala", "Entrar na sala" e, se houver sessão guardada, "Voltar para a sala XXXX". Nome do jogador pedido por um campo de texto simples (DOM sobre o canvas, `maxLength` 12) lembrado em `localStorage`.
  - `LobbyScene`: mostra o código grande, os 4 assentos (nome / "vaga" / quem é o criador / quem está offline), botão "Iniciar" só para o criador (habilitado com ≥1 pessoa; texto "vagas vazias viram bots"), "Sair". Ao receber o primeiro `update` com `handStarted`, abre `TableScene` (modo online).
  - `TableScene` online: faixa discreta "Fulano caiu — o bot joga por ele" / "voltou" a partir de `roomState`; se a conexão com o servidor cair, mensagem "Reconectando…" e tentativa de `rejoin` automática com a sessão guardada; falha final volta ao menu com aviso.
  - `EndScene` online: botão "Jogar de novo" só para o criador (chama `session.rematch()` e volta à mesa quando chegar o novo `handStarted`); demais veem "Aguardando o criador…"; botão "Sair da sala".

- [ ] **Step 1: Teste que falha:** `seatNames.test.ts`: com viewer 2 e sala com nomes A,B,C,D (humanos) devolve `["C","D","A","B"]` e `bots` todos `false`; assento 3 bot devolve `"Bot 4"` e `isBot: true`.
- [ ] **Step 2: Rodar e ver falhar; implementar `seatDisplay`; rodar: passa.**
- [ ] **Step 3: Implementar as cenas e a troca dos nomes fixos** (grep por `SEAT_NAMES`, `Bot 3`, `Juca`, `data.winner === 0`): o jogo local deve ficar visualmente igual.
- [ ] **Step 4: Verificação no navegador** (`online-check.mjs`, Playwright com 2 páginas): sobe o servidor local em porta livre, página A cria a sala e lê o código, página B entra, A inicia; ambas veem a própria mão embaixo, as cartas das outras três viradas; A joga uma carta e B vê a carta aparecer na posição correta; fecha a página B no meio da mão e confirma que o bot joga e a faixa "caiu" aparece na A; reabre B com o mesmo `localStorage` e confirma `rejoin`; termina a partida (`?fast`-like via ritmo curto do servidor) e testa "Jogar de novo". Zero erros no console. Screenshots em `/tmp/.../shots/` para o autor ver.
- [ ] **Step 5: `npm test --workspaces`, `npm run build -w @truco/client` e `match-check.mjs` (local) verdes. Commit** `client: lobby, nomes por assento, revanche e reconexão`.

---

### Task 8: Deploy e documentação

**Files:**
- Create: `render.yaml` (ou `packages/server/Dockerfile`), `docs/superpowers/notes/2026-12-13-deploy-fase2.md`
- Modify: `.github/workflows/deploy.yml` (variável `VITE_SERVER_URL` vinda de `vars.SERVER_URL`, testes do server no `npm test --workspaces`), `README.md`

**Interfaces:** o servidor sobe com `npm ci && npm run start -w @truco/server` lendo `PORT` e `CORS_ORIGIN`; healthcheck `GET /healthz`.

- [ ] **Step 1:** escrever `render.yaml` (serviço web Node, plano free, build `npm ci`, start `npm run start -w @truco/server`, `healthCheckPath: /healthz`, `CORS_ORIGIN=https://raphaelwilker.github.io`).
- [ ] **Step 2:** ajustar o workflow do Pages para passar `VITE_SERVER_URL=${{ vars.SERVER_URL }}` no build do client; sem a variável, o botão "Criar sala" mostra "Servidor indisponível" em vez de falhar em silêncio.
- [ ] **Step 3:** `README.md` e a nota de deploy: como rodar tudo localmente (`npm run dev -w @truco/server` + `npm run dev -w @truco/client`), como criar o serviço no Render e onde colar `SERVER_URL` (Settings > Secrets and variables > Actions > Variables) — passos manuais do autor, listados em ordem.
- [ ] **Step 4:** simular o ambiente de produção local: `PORT=4010 CORS_ORIGIN=http://localhost:8099 npm run start -w @truco/server`, build do client com `VITE_SERVER_URL=http://localhost:4010`, servi-lo em `8099` e repetir o roteiro de `online-check.mjs` contra essa configuração; aceitar só com zero erros de console (inclusive CORS).
- [ ] **Step 5: Commit** `deploy: render.yaml, variável do servidor e documentação`.

---

## Self-review (spec x plano)

- Salas, entrada por ordem, início pelo criador, bots nas vagas, queda no lobby e na partida, token, revanche, resposta de aposta: Tasks 2, 3, 4, 7.
- Pendências obrigatórias: sorteio injetável e `elevenTeam` (Task 1), validação e assento ligado ao socket (Tasks 1, 3, 4), ack em toda ação (Tasks 4, 6), perspectiva (Task 5), transporte injetado e exports (Tasks 1, 6).
- Deploy no Render e Pages com CORS: Task 8. Servidor só em memória: nenhuma tarefa de banco.
- Chamadas de tipos: `Ack`, `RoomSnapshot`, `GameTransport.send` retornando `SendResult` e `NetworkSession` usados com os mesmos nomes nas Tasks 2–7.
- Decisão tomada pelo plano (não estava no spec): assento de bot cuja dupla tem humano conectado também espera `partnerWaitMs` antes de responder uma aposta (evita a sala travar se o humano estiver ausente); no jogo local da fase 1 nada muda.
