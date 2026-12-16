# Sinais entre parceiros e chat da sala — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Parceiros trocam sinais secretos de manilha (4 rostos) e toda a sala conversa por um chat de texto com badge de não lidas, no online; o bot parceiro também sinaliza (online e partida local).

**Architecture:** Canal separado "conversa da sala", fora do estado da partida. O motor ganha só uma função pura (`manilhasNaMao`). O servidor autoritativo valida, limita e roteia: `chat` a toda a sala, `signal` só ao parceiro (seat+2). O cliente guarda o chat na `NetworkSession` (sobrevive a trocas de cena) e desenha modal, badge, painel de sinais e o rosto sobre o parceiro.

**Tech Stack:** TypeScript estrito, npm workspaces (`@truco/engine`, `@truco/protocol`, `@truco/server`, `@truco/client`), socket.io, Phaser 3 (DOM elements para texto), vitest.

**Spec:** `docs/superpowers/specs/2026-12-14-sinais-e-chat-design.md`

## Global Constraints

- Servidor autoritativo; falhas de ack levam código estável (`FailureCode`); textos de erro em pt-BR em `packages/server/src/messages.ts`.
- Sinal: significado "tenho a manilha deste naipe"; só o parceiro (seat+2) recebe; adversário nunca recebe sinal (rede, log ou estado).
- Chat: texto aparado (trim), não vazio, no máximo **200 caracteres**; texto puro (nunca HTML); últimas **50** mensagens em memória na sala, apagadas com a sala, sobrevivem à revanche.
- Limites por pessoa: **1 mensagem de chat por segundo**; **1 sinal a cada 2 segundos** (somam-se ao limite de 40 msgs/s por socket).
- Sinal exige mão em andamento (não exige a vez do remetente); chat vale em qualquer fase da sala (lobby, partida, fim). Sinal para parceiro bot ou desconectado = sucesso silencioso.
- Bot parceiro: no início de cada mão, 1 sinal por manilha que tiver (nunca em mão de ferro), espaçados **1200 ms**, só se o parceiro for humano conectado; cancelados se o humano voltar ao assento ou a mão acabar.
- Badge vermelha: 1 a 8 mostra o número; a partir de 9 mostra "+9"; zera ao abrir o chat; mensagens próprias e o histórico da reconexão não contam.
- Rosto: emoji do sistema 😛 (ouros) 😚 (espadas) 😳 (copas) 😉 (paus), visível ~3 s sobre o assento do parceiro.
- Partida local: sem chat (botão segue desativado com a dica "disponível no multiplayer"); o bot parceiro sinaliza via função do motor.
- Não commitar `*.zip`, `node_modules`, `dist`, `.superpowers/`. Nenhum identificador de modelo em código ou mensagens de commit além dos trailers pedidos.
- Rodar em cada tarefa: `npm test --workspace @truco/<pkg>` e `npx tsc --noEmit -p packages/<pkg>` (server e client) antes do commit.

## Review Focus

- Mensagem de chat com HTML, caracteres de controle ou de direção (bidi): servidor remove controle/bidi como faz com nomes; cliente usa `textContent` (T2, T6).
- Limite por pessoa não pode ser contornado reconectando: contadores por `token`, não por socket (T2, T3).
- Assentos do lobby deslocam quando alguém sai: "é minha" é decidido pelo servidor por destinatário (`mine`), não pelo número do assento (T2).
- Texto de exatamente 200 caracteres (e emoji contado por code point) aceito; 201 recusado (T2).
- Humano volta ao assento / mão termina no meio da fila de sinais do bot: nada é emitido depois (T4).
- Revanche mantém histórico e badge; badge não conta histórico da reconexão (T2, T5).

---

### Task 1: `manilhasNaMao` no motor

**Files:**
- Modify: `packages/engine/src/cards.ts`
- Test: `packages/engine/test/cards.test.ts`

**Interfaces:**
- Produces: `manilhasNaMao(hand: readonly Card[], vira: Card): Suit[]` — naipes das manilhas presentes em `hand`, na ordem de `SUIT_ORDER` (ouros, espadas, copas, paus), sem repetição.

- [ ] **Step 1: Testes que falham** em `cards.test.ts`: (a) vira `{rank:'2',suit:'hearts'}` → manilha `3`; mão `[3♦, 3♣, K♠]` devolve `['diamonds','clubs']`; (b) mão sem manilha devolve `[]`; (c) vira `3` → manilha `Q` (volta ao início da ordem), mão `[Q♥]` devolve `['hearts']`; (d) a ordem do resultado segue `SUIT_ORDER` mesmo com a mão em outra ordem.
- [ ] **Step 2:** `npm test --workspace @truco/engine -- cards` → FALHA (função inexistente).
- [ ] **Step 3: Implementar** `manilhasNaMao` em `cards.ts` usando `manilhaFor` e `SUIT_ORDER` (exportada pelo `index.ts` já existente).
- [ ] **Step 4:** mesmo comando → PASSA; `npm test --workspace @truco/engine` verde.
- [ ] **Step 5: Commit** `feat(engine): manilhasNaMao`.

---

### Task 2: Chat no servidor (protocolo, mensagens, histórico)

**Files:**
- Modify: `packages/protocol/src/index.ts`, `packages/server/src/messages.ts`, `packages/server/src/net/gameServer.ts`
- Create: `packages/server/src/rooms/ChatLog.ts`
- Test: `packages/server/test/chatLog.test.ts`, `packages/server/test/chat.integration.test.ts` (seguir o estilo/helpers de `integration.test.ts`)

**Interfaces:**
- Produces (protocol):
  - `FailureCode` ganha `'CHAT_TOO_FAST' | 'INVALID_TEXT' | 'SIGNAL_TOO_FAST' | 'INVALID_SIGNAL' | 'NO_HAND_IN_PROGRESS'` (os três últimos são usados na T3; declarar todos aqui para `FAILURE_MESSAGES` compilar).
  - `interface ChatMessage { from: Seat; name: string; text: string; at: number; mine: boolean }` (`at` = epoch ms do servidor; `from` = assento no momento do envio, só informativo).
  - `ClientToServerEvents.chat(p: { text: string }, ack: (a: Ack) => void): void`.
  - `ServerToClientEvents.chat(m: ChatMessage): void` e `chatHistory(messages: ChatMessage[]): void`.
- Produces (server): `class ChatLog { constructor(max = 50); add(entry: { token: string; from: Seat; name: string; text: string; at: number }): void; viewFor(token: string): ChatMessage[] }` (`viewFor` marca `mine` por destinatário e devolve cópias).
- Produces (messages.ts): constantes pt-BR `CHAT_TOO_FAST`, `INVALID_TEXT`, `SIGNAL_TOO_FAST`, `INVALID_SIGNAL`, `NO_HAND_IN_PROGRESS` registradas em `FAILURE_MESSAGES` (o tipo `Record` obriga). `NO_HAND_IN_PROGRESS` tem texto próprio: "Não há mão em andamento."
- Consumes: `SlidingWindowCounter` (`net/rateLimit.ts`), `normalizeName`-style limpeza (`UNSAFE_CHARS` em `rooms/Room.ts`: exportar a regex ou uma função `stripUnsafe(raw): string` e usá-la nos dois lugares).

- [ ] **Step 1: Testes de `ChatLog`:** guarda no máximo 50 (o 51º expulsa o mais antigo); `viewFor(token)` marca `mine` só nas do próprio token; a ordem é cronológica.
- [ ] **Step 2: Testes de integração** (4 sockets numa sala, como em `integration.test.ts`): (a) `chat` no lobby chega a todos com `mine:true` só no remetente, e o ack é ok; (b) funciona também com partida em andamento e depois do fim; (c) texto vazio/só espaços → `INVALID_TEXT`; 200 caracteres aceito (inclusive 200 emoji); 201 recusado; (d) caracteres de controle e bidi são removidos, HTML chega literal como texto; (e) 2ª mensagem dentro de 1 s da mesma pessoa → `CHAT_TOO_FAST`, mesmo trocando de socket via `rejoin` (contador por token); outra pessoa não é afetada; o relógio é o `now` injetável do servidor; (f) quem não está em sala recebe `NOT_IN_ROOM`; (g) `createRoom`/`joinRoom`/`rejoin` fazem o servidor emitir `chatHistory` ao socket depois do ack (lobby recém-chegado vê o que já foi dito, com `mine` correto); (h) revanche não apaga o histórico; sala removida apaga.
- [ ] **Step 3:** rodar → FALHAM.
- [ ] **Step 4: Implementar** `ChatLog.ts`; `RoomEntry` ganha `chat: ChatLog`; handler `chat` em `gameServer.ts` registrado com `on('chat', …)` (valida com `requireObject`/`requireString` limite de entrada 1000, depois limpa/aparar/validar 1..200 code points; contador `SlidingWindowCounter(1000, now)` chave = token; nome = nome do assento em `room.snapshot()`); envia a cada socket de `entry.sockets` o `ChatMessage` com `mine` próprio; `chatHistory` emitido via `defer` após o ack nos três handlers de entrada. Limpar o contador no `sweep` (`prune`).
- [ ] **Step 5:** testes do pacote e `tsc` verdes. **Commit** `feat(server): chat da sala com histórico e limite por pessoa`.

---

### Task 3: Sinais humanos no servidor

**Files:**
- Modify: `packages/protocol/src/index.ts`, `packages/server/src/net/gameServer.ts`, `packages/server/src/game/MatchRunner.ts`
- Test: `packages/server/test/signal.integration.test.ts`

**Interfaces:**
- Produces (protocol): `interface SignalMessage { from: Seat; suit: Suit }` (`Suit` do engine); `ClientToServerEvents.signal(p: { suit: Suit }, ack: (a: Ack) => void)`; `ServerToClientEvents.signal(m: SignalMessage)`.
- Produces (runner): getter `MatchRunner.handInProgress: boolean` — verdadeiro quando há mão em jogo (fase `inHand` ou `elevenDecision`, runner iniciado e não parado).
- Consumes: códigos/mensagens da T2.

- [ ] **Step 1: Testes** (4 humanos conectados, partida iniciada): (a) assento 0 sinaliza `clubs` → só o assento 2 recebe `signal {from:0, suit:'clubs'}`; assentos 1 e 3 e o próprio 0 não recebem nada (verificar nos 4 sockets); (b) `suit` fora dos 4 naipes ou não-string → `INVALID_SIGNAL`; (c) sem partida iniciada (lobby) ou entre mãos (`handOver`) / fim → `NO_HAND_IN_PROGRESS`; (d) enviar sem ser a vez funciona; (e) 2º sinal em < 2 s da mesma pessoa → `SIGNAL_TOO_FAST` (por token, vale após reconexão); (f) parceiro é bot → ack ok e ninguém recebe; parceiro humano desconectado → ack ok e ninguém recebe.
- [ ] **Step 2:** rodar → FALHAM.
- [ ] **Step 3: Implementar** `MatchRunner.handInProgress`; handler `signal` em `gameServer.ts` (valida bind, `room.phase==='playing'` e `runner?.handInProgress`, depois naipe, depois limite `SlidingWindowCounter(2000, now)` por token; destino = `partnerOf(seat)` do engine; entrega só se `socketForSeat` existir e o assento do parceiro for humano conectado).
- [ ] **Step 4:** testes e `tsc` verdes. **Commit** `feat(server): sinais entre parceiros`.

---

### Task 4: Bot parceiro sinaliza (servidor)

**Files:**
- Create: `packages/server/src/game/BotSignals.ts`
- Modify: `packages/server/src/game/MatchRunner.ts`, `packages/server/src/net/gameServer.ts`, `packages/server/src/config.ts`, `packages/server/src/net/createServer.ts` (repassar a opção, no padrão de `turnTimeoutMs`), `docs/superpowers/notes/2026-12-13-deploy-fase2.md` (uma linha sobre `BOT_SIGNAL_SPACING_MS`)
- Test: `packages/server/test/botSignals.test.ts` (unidade, `fakeScheduler`), ampliar `matchRunner.test.ts`/`config.test.ts`

**Interfaces:**
- Produces: `MatchTiming.botSignalSpacingMs: number` (padrão 1200 aplicado no `GameServer`/config; 0 desliga); `ServerEnvConfig.botSignalSpacingMs?`, variável `BOT_SIGNAL_SPACING_MS` (inteiro 0..60000, mesmo `readBoundedInt`).
- Produces: `RunnerOptions.signal(to: Seat, from: Seat, suit: Suit): void` (o `GameServer` entrega só ao `socketForSeat(to)` com evento `signal`).
- Produces: `class BotSignals { constructor(deps: { scheduler: Scheduler; spacingMs: number; suitsOf(from: Seat): Suit[]; stillValid(from: Seat, to: Seat): boolean; send(to: Seat, from: Seat, suit: Suit): void }); startHand(): void; cancel(): void }` — `startHand` cancela o que estava pendente e, para cada `from` em `SEATS` com `suitsOf(from).length>0`, agenda cada naipe a `spacing*(i+1)` ms (i = índice do naipe daquele bot); na hora de enviar, só envia se `stillValid(from, partnerOf(from))`.
- Consumes: `manilhasNaMao` (T1); no runner `suitsOf(seat)` = `[]` se `hand.special==='iron'` ou o assento não é controlado por bot (`botControlled`), senão `manilhasNaMao(hand.hands[seat], hand.vira)`; `stillValid` = `handInProgress && botControlled(from) && isHuman(to) && isConnected(to)`.

- [ ] **Step 1: Testes de `BotSignals`** (scheduler falso): emite em ordem com o espaçamento certo; `cancel()` e novo `startHand()` descartam pendentes (nada da mão anterior sai); `stillValid` falso no momento do envio suprime só aquele envio; `spacingMs=0` não agenda nada.
- [ ] **Step 2: Testes no runner/integração:** (a) parceiro bot de humano conectado, com manilha na mão → o humano recebe `signal` com o naipe certo (embaralhador determinístico `sequenceShuffler`/seed escolhido para o bot ter manilha; pegar a verdade pelo `onDeal` de `helpers.ts`); (b) os adversários não recebem nenhum; (c) mão de ferro: nenhum sinal; (d) assento de humano caído (bot temporário) sinaliza ao parceiro humano, e se o humano volta antes do envio, nada sai; (e) mão termina antes do envio: nada sai; (f) parceiro humano desconectado: nada sai; (g) `config`: `BOT_SIGNAL_SPACING_MS` válido/ inválido (mensagem nomeando a variável).
- [ ] **Step 3:** rodar → FALHAM.
- [ ] **Step 4: Implementar** `BotSignals.ts`; `MatchRunner` chama `signals.startHand()` onde a mão é distribuída (em `start()`, `restart()` e quando `apply` produz evento `handStarted`) e `signals.cancel()` em `stop()` e quando o estado vira `handOver`/`matchOver`; `connectionChanged()` não cria sinais novos (o `stillValid` cuida). Config + repasse + nota de deploy.
- [ ] **Step 5:** testes e `tsc` verdes. **Commit** `feat(server): bot parceiro sinaliza manilhas`.

---

### Task 5: Sessão do cliente — chat, sinais e contagem de não lidas

**Files:**
- Create: `packages/client/src/network/ChatState.ts`, `packages/client/src/ui/badgeLabel.ts`
- Modify: `packages/client/src/network/NetworkSession.ts`
- Test: `packages/client/test/chatState.test.ts`, `packages/client/test/badgeLabel.test.ts`, ampliar `sessionReconnect.test.ts` ou novo `sessionChat.test.ts` (usar `FakeSocket`)

**Interfaces:**
- Produces: `badgeLabel(unread: number): string` — `''` para ≤0, `'1'`..`'8'`, `'+9'` para ≥9.
- Produces: `class ChatState { readonly messages: ChatMessage[]; unread: number; open: boolean; setHistory(m: ChatMessage[]): void; receive(m: ChatMessage): void; setOpen(open: boolean): void; onChange(cb: () => void): () => void }` — `receive` guarda no máximo 50 e só soma `unread` se `!m.mine && !open`; `setHistory` substitui e **não** mexe em `unread`; `setOpen(true)` zera `unread`; abrir não é afetado por mensagens recebidas com `open=true` (não soma).
- Produces (`NetworkSession`): `readonly chat: ChatState` (um por sessão; limpo em `leave()`); `sendChat(text: string): Promise<Ack>`; `sendSignal(suit: Suit): Promise<Ack>`; `onSignal(cb: (m: SignalMessage) => void): () => void`. O socket do `createSocket` escuta `chat`, `chatHistory` e `signal`.
- Consumes: tipos do protocolo (T2, T3).

- [ ] **Step 1: Testes:** `badgeLabel` (0→'', 1, 8, 9→'+9', 25→'+9'); `ChatState` (soma de outras pessoas; próprias não somam; com `open` não soma; `setOpen(true)` zera; `setHistory` não soma; limite de 50 expulsa as antigas; `onChange` dispara em cada mudança e o unsubscribe funciona); `NetworkSession` com `FakeSocket`: evento `chat` do servidor chega em `session.chat`; `chatHistory` idem; `sendChat('oi')` emite `chat {text:'oi'}` e resolve com o ack; `signal` do servidor chama `onSignal`; `leave()` esvazia o chat.
- [ ] **Step 2:** rodar → FALHAM.
- [ ] **Step 3: Implementar** os dois arquivos novos e as mudanças na sessão (`request('chat', { text })`, `request('signal', { suit })`; `Listeners<SignalMessage>`).
- [ ] **Step 4:** `npm test --workspace @truco/client` e `tsc` verdes. **Commit** `feat(client): estado do chat e sinais na sessão`.

---

### Task 6: Interface do chat (botão, badge, modal) em lobby, mesa e fim

**Files:**
- Create: `packages/client/src/ui/ChatPanel.ts`, `packages/client/src/ui/ChatButton.ts`
- Modify: `packages/client/src/ui/Hud.ts`, `packages/client/src/scenes/TableScene.ts`, `packages/client/src/scenes/LobbyScene.ts`, `packages/client/src/scenes/EndScene.ts`, `packages/client/src/ui/HelpPanel.ts` (só se citar o chat como indisponível)
- Test: lógica pura nos testes da T5; verificação visual no passo 5 (o repositório não tem testes de DOM).

**Interfaces:**
- Produces: `class ChatPanel { constructor(scene: Phaser.Scene, session: NetworkSession); toggle(): void; isOpen: boolean; destroy(): void }` — modal central (fundo escuro clicável fecha), lista rolável das `session.chat.messages` ("Nome: texto", mais novas embaixo, rola para o fim ao chegar mensagem), campo de texto (`maxLength 200`), botão Enviar e tecla Enter; mostra o motivo do ack em falha (ex.: `CHAT_TOO_FAST`) numa linha pequena; **todo texto de usuário entra por `textContent`** (nunca `innerHTML`); `session.chat.setOpen(true/false)` ao abrir/fechar; reabre sem perder o rascunho.
- Produces: `class ChatButton { constructor(scene: Phaser.Scene, x: number, y: number, session: NetworkSession); destroy(): void }` — ícone de balão (mesmo desenho do HUD), badge vermelha (`0xd8322f`) com `badgeLabel(session.chat.unread)` no canto superior direito, oculta quando 0; clique → `ChatPanel.toggle()`; atualiza por `session.chat.onChange` e se desinscreve no shutdown (`untilShutdown`).
- Consumes: `NetworkSession.chat`, `sendChat` (T5).
- `Hud` passa a receber `session: NetworkSession | null`: com sessão, o botão de chat do HUD (x=1234, y=46) é o `ChatButton` (balão ativo, sem tooltip); sem sessão (partida local), mantém exatamente o comportamento atual (desativado + tooltip).
- Lobby: `ChatButton` no canto superior direito (x≈1234, y≈46); End online: idem (apenas quando `data.session`).

- [ ] **Step 1: Implementar** `ChatPanel` e `ChatButton`; ligar no `Hud` (novo parâmetro; `TableScene` passa `this.session`), `LobbyScene` e `EndScene` (modo online).
- [ ] **Step 2:** `npm run build --workspace @truco/client` e `tsc` verdes; testes do client verdes.
- [ ] **Step 3: Verificação no navegador** (Playwright pré-instalado, servidor local com `BOT_DELAY_MS`/`NEXT_HAND_DELAY_MS` curtos; seguir o roteiro dos "online-check" já usados no projeto, se existir script; senão script descartável fora do repositório): dois jogadores na sala: mensagem enviada no lobby aparece no outro com badge "1"; abrir zera; enviar 9 mensagens (respeitando 1/s) mostra "+9"; a mesma conversa e a badge continuam depois de iniciar a partida e na tela de fim; texto `<img src=x onerror=alert(1)>` aparece literal; partida local mantém o botão desativado com a dica. Relatar o que foi e o que não foi verificado.
- [ ] **Step 4: Commit** `feat(client): chat com badge e modal em todas as telas da sala`.

---

### Task 7: Interface dos sinais (online e partida local)

**Files:**
- Create: `packages/client/src/ui/signalFaces.ts`, `packages/client/src/ui/SignalPanel.ts`, `packages/client/src/ui/SignalBubble.ts`
- Modify: `packages/client/src/scenes/TableScene.ts`, `packages/client/src/localTransport.ts`
- Test: `packages/client/test/signalFaces.test.ts`, ampliar `localTransport.test.ts`

**Interfaces:**
- Produces: `SIGNAL_FACES: Record<Suit, string>` = `{ diamonds: '😛', spades: '😚', hearts: '😳', clubs: '😉' }` e `SIGNAL_SUITS: readonly Suit[]` na ordem de `SUIT_ORDER`.
- Produces: `LocalTransport.partnerManilhas(): Suit[]` — naipes de manilha na mão do assento parceiro do humano (`partnerOf(humanSeat)`) na mão corrente (`manilhasNaMao`), `[]` se não há mão ou a mão é de ferro.
- Produces: `class SignalBubble { constructor(scene: Phaser.Scene); show(suit: Suit): void }` — mostra o rosto grande sobre o assento do parceiro (assento de tela 2, posição de `badgePosition(2)`) por ~3000 ms (substitui o anterior); não aparece em `isFastMode()` além de existir para os testes de navegador (expor `shown` como em `PresenceStrip`).
- Produces: `class SignalPanel { constructor(scene: Phaser.Scene, onPick: (suit: Suit) => void); setEnabled(on: boolean): void }` — botão redondo "rosto" perto da mão do jogador (acima de `BUTTONS`, sem sobrepor Truco/Correr) que abre/fecha um painel com os 4 rostos; escolher chama `onPick` e fecha; desabilitado cinza.
- `TableScene` online: cria painel+balão; `onPick` → `session.sendSignal(suit)` (falha: mostra o motivo numa linha curta que some); `session.onSignal(m => bubble.show(m.suit))` (desinscrever no shutdown); habilitado só quando a última view está em `inHand`/`elevenDecision` **e** o assento parceiro (via `session.lastRoom`) é humano conectado. Reavaliar a cada `roomState` e a cada update.
- `TableScene` local: sem painel; a cada `handStarted` recebido, para cada naipe de `transport.partnerManilhas()` agenda `bubble.show` espaçado 1200 ms (timers do Phaser, cancelados no shutdown e ao fim da mão). Bot parceiro sinaliza só o que tem.

- [ ] **Step 1: Testes que falham:** `signalFaces` (4 rostos distintos, um por naipe, ordem); `partnerManilhas` com seed/`initialScores` fixos: mão normal devolve exatamente os naipes das manilhas do assento 2 (conferir contra o estado via `viewFor` do engine num teste que force a mão por seed conhecido ou monte estado com helpers do `engine`), mão de ferro (`initialScores [11,11]`) devolve `[]`, antes de `start()`/depois do fim devolve `[]`.
- [ ] **Step 2:** rodar → FALHAM.
- [ ] **Step 3: Implementar** `signalFaces.ts`, `partnerManilhas`, `SignalBubble`, `SignalPanel`, e a ligação na `TableScene` (online e local).
- [ ] **Step 4:** `npm test --workspace @truco/client`, `tsc` e `npm run build --workspace @truco/client` verdes.
- [ ] **Step 5: Verificação no navegador:** dois humanos parceiros + 2 bots: o painel só habilita com mão em andamento; escolher um rosto mostra o rosto no parceiro (e em nenhum adversário, conferindo pelo `shown` de cada página); com parceiro bot o botão fica desativado e o bot sinaliza sozinho suas manilhas; partida local mostra o rosto do bot parceiro no início das mãos em que ele tem manilha (comparar com a mão dele via `?debug`/hooks existentes ou log de teste). Relatar o que foi e o que não foi verificado.
- [ ] **Step 6: Commit** `feat(client): sinais entre parceiros e bot parceiro sinalizando`.
