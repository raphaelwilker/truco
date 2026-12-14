import { afterEach, describe, expect, it, vi } from 'vitest';
import { io as ioClient, type Socket } from 'socket.io-client';
import { chooseAction, partnerOf, SEAT_COUNT, teamOf, type Action, type PlayerView, type Seat, type Special, type Team } from '@truco/engine';
import type { GameUpdate, RoomStateMessage } from '@truco/protocol';
import { createGameServer, MAX_MESSAGE_BYTES } from '../src/net/createServer';
import { MAX_CONNECTIONS_PER_IP, MAX_FAILED_ATTEMPTS_PER_MINUTE, MESSAGES_PER_SECOND } from '../src/net/gameServer';
import {
  FIELD_NAME,
  fieldTooLong,
  MATCH_ALREADY_STARTED,
  MATCH_NOT_OVER,
  ONLY_CREATOR_REMATCHES,
  ONLY_CREATOR_STARTS,
  ROOM_FULL,
  ROOM_NOT_FOUND,
  SERVER_FULL,
  TOO_MANY_ATTEMPTS,
  TOO_MANY_CONNECTIONS,
  TOO_MANY_MESSAGES,
  failureCode,
  INVALID_SESSION,
  ROOM_GONE,
} from '../src/messages';
import { sequenceShuffler } from './helpers';

type AckResult = { ok: boolean; reason?: string; code?: string; token?: string; seat?: Seat };

interface Client {
  socket: Socket;
  updates: GameUpdate[];
  states: RoomStateMessage[];
  /** Every message received, serialized, to look for leaked tokens. */
  raw: string[];
  disconnected: boolean;
  emit(event: string, ...args: unknown[]): Promise<AckResult>;
}

const ACK_TIMEOUT_MS = 3000;
/** Wait after a rate-limited action before retrying: just past the one-second message window. */
const RATE_LIMIT_RETRY_MS = 1100;
/** Matches with bots on a zero delay finish in well under this. */
const MATCH_TIMEOUT_MS = 30_000;
const FULL_MATCH_TEST_TIMEOUT_MS = 60_000;
/** The name length named in the plan's review focus: far above the 100-character input limit. */
const HUGE_NAME_LENGTH = 10_000;
/** A short time limit, so an idle human runs out of time quickly. */
const SHORT_TURN_TIMEOUT_MS = 50;

const servers: Array<{ close(): Promise<void> }> = [];
const clients: Client[] = [];

afterEach(async () => {
  for (const c of clients.splice(0)) c.socket.disconnect();
  for (const s of servers.splice(0)) await s.close();
});

/** Real time plus an offset the test can move forward, so rate windows pass without waiting. */
function testClock() {
  let offset = 0;
  return { now: () => Date.now() + offset, advance: (ms: number) => (offset += ms) };
}

function startServer(extra: Partial<Parameters<typeof createGameServer>[0]> = {}) {
  const server = createGameServer({
    port: 0,
    corsOrigin: '*',
    botDelayMs: 0,
    nextHandDelayMs: 0,
    partnerWaitMs: 0,
    shuffler: sequenceShuffler(11),
    ...extra,
  });
  servers.push(server);
  return server;
}

async function connect(port: number, headers?: Record<string, string>): Promise<Client> {
  const socket = ioClient(`http://localhost:${port}`, {
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
    extraHeaders: headers,
  });
  const c: Client = {
    socket,
    updates: [],
    states: [],
    raw: [],
    disconnected: false,
    emit: (event, ...args) => socket.timeout(ACK_TIMEOUT_MS).emitWithAck(event, ...args) as Promise<AckResult>,
  };
  socket.on('update', (u: GameUpdate) => {
    c.updates.push(u);
    c.raw.push(JSON.stringify(u));
  });
  socket.on('roomState', (s: RoomStateMessage) => {
    c.states.push(s);
    c.raw.push(JSON.stringify(s));
  });
  socket.on('disconnect', () => {
    c.disconnected = true;
  });
  clients.push(c);
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', () => resolve());
    socket.once('connect_error', reject);
  });
  return c;
}

async function waitFor(pred: () => boolean, ms = 5000): Promise<void> {
  const start = Date.now();
  while (!pred()) {
    if (Date.now() - start > ms) throw new Error('waitFor: condition never reached');
    await new Promise((r) => setTimeout(r, 5));
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const lastState = (c: Client) => c.states[c.states.length - 1];
const lastView = (c: Client) => c.updates[c.updates.length - 1]?.view;

/** Room with a creator plus `others` more humans. */
async function roomWith(port: number, others: number) {
  const creator = await connect(port);
  const created = await creator.emit('createRoom', { name: 'Ana' });
  expect(created.ok).toBe(true);
  const code = created.code!;
  const acks: AckResult[] = [created];
  const all = [creator];
  for (let i = 0; i < others; i++) {
    const c = await connect(port);
    const a = await c.emit('joinRoom', { code, name: `P${i + 1}` });
    acks.push(a);
    all.push(c);
  }
  return { code, clients: all, acks };
}

/** Plays legal actions from `view.legal` (never `nextHand`, `requestBet` or `fold`). */
function autoPlay(c: Client): void {
  const pick = (v: PlayerView): Action | undefined =>
    v.legal.find((a) => a.type === 'play' || a.type === 'playBlind') ??
    v.legal.find((a) => a.type === 'respondBet' && a.response === 'accept') ??
    v.legal.find((a) => a.type === 'decideEleven' && a.play);
  const act = (v: PlayerView) => {
    const a = pick(v);
    if (!a) return;
    c.emit('action', { action: a })
      .then((r) => {
        // Rate limited: try again with the latest view once the window has passed.
        if (!r.ok && r.reason === TOO_MANY_MESSAGES) setTimeout(() => act(lastView(c)!), RATE_LIMIT_RETRY_MS);
      })
      .catch(() => undefined);
  };
  c.socket.on('update', (u: GameUpdate) => act(u.view));
}

/** Two humans (seats 0 and 1, both auto-playing) and two bots play one match to the end. */
async function playMatchToTheEnd(port: number) {
  const { clients: cs, acks, code } = await roomWith(port, 1);
  const [a, b] = cs as [Client, Client];
  autoPlay(a);
  autoPlay(b);
  expect((await a.emit('startMatch')).ok).toBe(true);
  await waitFor(() => lastView(a)?.phase === 'matchOver' && lastView(b)?.phase === 'matchOver', MATCH_TIMEOUT_MS);
  await waitFor(() => lastState(a)?.phase === 'finished' && lastState(b)?.phase === 'finished');
  return { a, b, acks, code };
}

/** Cards `seat` may see of `target`: own, or the partner on an eleven hand for the eleven team. */
function maySee(seat: Seat, target: Seat, special: Special, elevenTeam: Team | null): boolean {
  if (special === 'iron') return false;
  if (target === seat) return true;
  return special === 'eleven' && elevenTeam === teamOf(seat) && target === partnerOf(seat);
}

function assertNoLeak(seat: Seat, updates: GameUpdate[]): void {
  let elevenTeam: Team | null = null;
  for (const u of updates) {
    expect(u.view.seat).toBe(seat);
    for (const e of u.events) {
      if (e.type === 'handStarted') {
        elevenTeam = e.elevenTeam;
        e.hands.forEach((h, t) => {
          if (!maySee(seat, t as Seat, e.special, e.elevenTeam)) expect(h).toBeNull();
        });
      }
    }
    u.view.hands.forEach((h, t) => {
      if (!maySee(seat, t as Seat, u.view.special, elevenTeam)) expect(h).toBeNull();
    });
  }
}

describe('servidor socket.io: http e sala', () => {
  it('GET /healthz devolve 200 ok', async () => {
    const server = startServer();
    const res = await fetch(`http://localhost:${server.port}/healthz`);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('ok');
  });

  it('quem entra recebe os assentos em ordem; sala cheia e sala inexistente sao recusadas', async () => {
    const server = startServer();
    const { code, acks, clients: cs } = await roomWith(server.port, SEAT_COUNT - 1);
    expect(code).toMatch(/^[BCDFGHJKLMNPQRSTVWXZ]{4}$/);
    expect(acks.map((a) => a.seat)).toEqual([0, 1, 2, 3]);
    expect(acks.every((a) => typeof a.token === 'string' && a.token.length >= 16)).toBe(true);
    const fifth = await connect(server.port);
    expect(await fifth.emit('joinRoom', { code, name: 'Quinto' })).toEqual({ ok: false, reason: ROOM_FULL, code: failureCode(ROOM_FULL) });
    expect(await fifth.emit('joinRoom', { code: 'ZZZZ', name: 'X' })).toEqual({ ok: false, reason: ROOM_NOT_FOUND, code: failureCode(ROOM_NOT_FOUND) });
    await waitFor(() => lastState(cs[0]!)?.seats.filter((s) => s.kind === 'human').length === SEAT_COUNT);
    expect(lastState(cs[0]!)!.seats.map((s) => s.name)).toEqual(['Ana', 'P1', 'P2', 'P3']);
  });

  it('nenhum roomState carrega tokens', async () => {
    const server = startServer();
    const { acks, clients: cs } = await roomWith(server.port, SEAT_COUNT - 1);
    await waitFor(() => lastState(cs[0]!)?.seats.filter((s) => s.kind === 'human').length === SEAT_COUNT);
    const tokens = acks.map((a) => a.token!);
    for (const c of cs) for (const msg of c.raw) for (const t of tokens) expect(msg).not.toContain(t);
  });

  it('roomState traz yourSeat de cada socket, recalculado depois do deslocamento no lobby', async () => {
    const server = startServer();
    const { clients: cs } = await roomWith(server.port, 2);
    const [a, b, c] = cs as [Client, Client, Client];
    await waitFor(() => lastState(c)?.yourSeat === 2 && lastState(b)?.yourSeat === 1 && lastState(a)?.yourSeat === 0);
    a.socket.disconnect();
    await waitFor(() => lastState(b)?.seats[2]?.kind === 'empty');
    expect(lastState(b)!.yourSeat).toBe(0);
    expect(lastState(b)!.creatorSeat).toBe(0);
    expect(lastState(c)!.yourSeat).toBe(1);
  });

  it('criador sai no lobby: os assentos sobem e o novo criador e quem inicia', async () => {
    const server = startServer();
    const { clients: cs } = await roomWith(server.port, 2);
    const [a, b, c] = cs as [Client, Client, Client];
    a.socket.disconnect();
    await waitFor(() => lastState(b)?.seats.filter((s) => s.kind === 'human').length === 2);
    const s = lastState(b)!;
    expect(s.creatorSeat).toBe(0);
    expect(s.seats[0]!.name).toBe('P1');
    expect(s.seats[1]!.name).toBe('P2');
    expect(await c.emit('startMatch')).toEqual({ ok: false, reason: ONLY_CREATOR_STARTS, code: failureCode(ONLY_CREATOR_STARTS) });
    expect((await b.emit('startMatch')).ok).toBe(true);
  });

  it('leaveRoom no lobby libera o assento e o socket pode criar outra sala', async () => {
    const server = startServer();
    const { clients: cs } = await roomWith(server.port, 1);
    const [a, b] = cs as [Client, Client];
    expect((await b.emit('leaveRoom')).ok).toBe(true);
    await waitFor(() => lastState(a)?.seats[1]?.kind === 'empty');
    expect((await b.emit('createRoom', { name: 'Nova' })).ok).toBe(true);
  });

  it('sala sem conexoes e apagada apos o ttl', async () => {
    const server = startServer({ roomTtlMs: 30 });
    const { code, clients: cs } = await roomWith(server.port, 0);
    expect((await cs[0]!.emit('startMatch')).ok).toBe(true);
    cs[0]!.socket.disconnect();
    await sleep(250);
    const c = await connect(server.port);
    expect(await c.emit('joinRoom', { code, name: 'Tarde' })).toEqual({ ok: false, reason: ROOM_NOT_FOUND, code: failureCode(ROOM_NOT_FOUND) });
  });
});

describe('servidor socket.io: partida', () => {
  it('so o criador inicia; vagas viram bots; ninguem entra depois do inicio', async () => {
    const server = startServer();
    const { clients: cs } = await roomWith(server.port, 1);
    const [a, b] = cs as [Client, Client];
    expect(await b.emit('startMatch')).toEqual({ ok: false, reason: ONLY_CREATOR_STARTS, code: failureCode(ONLY_CREATOR_STARTS) });
    expect((await a.emit('startMatch')).ok).toBe(true);
    await waitFor(() => lastState(a)?.phase === 'playing');
    expect(lastState(a)!.seats.map((s) => s.kind)).toEqual(['human', 'human', 'bot', 'bot']);
    const late = await (await connect(server.port)).emit('joinRoom', { code: lastState(a)!.code, name: 'Tarde' });
    expect(late).toEqual({ ok: false, reason: MATCH_ALREADY_STARTED, code: failureCode(MATCH_ALREADY_STARTED) });
    expect(await a.emit('rematch')).toEqual({ ok: false, reason: MATCH_NOT_OVER, code: failureCode(MATCH_NOT_OVER) });
  });

  it('2 humanos + 2 bots jogam ate matchOver sem nenhuma carta alheia nem token alheio', async () => {
    const server = startServer();
    const { a, b, acks } = await playMatchToTheEnd(server.port);
    expect(lastView(a)!.winner).not.toBeNull();
    assertNoLeak(0, a.updates);
    assertNoLeak(1, b.updates);
    const tokens = acks.map((x) => x.token!);
    for (const msg of a.raw) expect(msg).not.toContain(tokens[1]);
    for (const msg of b.raw) expect(msg).not.toContain(tokens[0]);
  }, FULL_MATCH_TEST_TIMEOUT_MS);

  it('revanche: recusada para quem nao e criador; o criador recomeca com placar 0x0', async () => {
    const server = startServer();
    const { a, b } = await playMatchToTheEnd(server.port);
    expect(await b.emit('rematch')).toEqual({ ok: false, reason: ONLY_CREATOR_REMATCHES, code: failureCode(ONLY_CREATOR_REMATCHES) });
    expect(lastState(a)!.phase).toBe('finished');
    const before = a.updates.length;
    expect((await a.emit('rematch')).ok).toBe(true);
    await waitFor(() => a.updates.length > before && lastState(a)?.phase === 'playing');
    const first = a.updates[before]!;
    expect(first.view.scores).toEqual([0, 0]);
    expect(first.events[0]?.type).toBe('handStarted');
  }, FULL_MATCH_TEST_TIMEOUT_MS);

  it('fim de partida com o criador desconectado: o proximo humano conectado pede revanche', async () => {
    const server = startServer();
    const { a, b } = await playMatchToTheEnd(server.port);
    a.socket.disconnect();
    await waitFor(() => lastState(b)?.seats[0]?.connected === false);
    expect(lastState(b)!.creatorSeat).toBe(1);
    expect((await b.emit('rematch')).ok).toBe(true);
    await waitFor(() => lastState(b)?.phase === 'playing');
  }, FULL_MATCH_TEST_TIMEOUT_MS);

  it('erro num passo de bot para so aquela sala; o processo e as outras salas seguem', async () => {
    let first = true;
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const server = startServer({
        chooseBotAction: (v, rng) => {
          if (first) {
            first = false;
            throw new Error('bot quebrado');
          }
          return chooseAction(v, rng);
        },
      });
      // Room 1: the creator plays alone; the first bot move throws.
      const one = await connect(server.port);
      expect((await one.emit('createRoom', { name: 'Um' })).ok).toBe(true);
      expect((await one.emit('startMatch')).ok).toBe(true);
      // Make sure a bot has to act: if seat 0 is to play, play once.
      await waitFor(() => one.updates.length > 0);
      const v = lastView(one)!;
      const p = v.legal.find((x) => x.type === 'play' || x.type === 'playBlind');
      if (p && v.turn === 0) await one.emit('action', { action: p });
      await waitFor(() => lastState(one)?.phase === 'finished');
      expect(first).toBe(false);

      // Room 2 works: two humans and two bots play to the end.
      await playMatchToTheEnd(server.port);

      // Room 1 can start over with a fresh match.
      const before = one.updates.length;
      expect((await one.emit('rematch')).ok).toBe(true);
      await waitFor(() => one.updates.length > before);
      expect(one.updates[before]!.view.scores).toEqual([0, 0]);
    } finally {
      spy.mockRestore();
    }
  }, FULL_MATCH_TEST_TIMEOUT_MS);
});

describe('servidor socket.io: tempo limite da vez', () => {
  it('humano conectado parado: o bot age por ele e todos recebem o update com timedOutSeat', async () => {
    const server = startServer({ turnTimeoutMs: SHORT_TURN_TIMEOUT_MS });
    const { clients: cs } = await roomWith(server.port, 1);
    const [a, b] = cs as [Client, Client];
    expect((await a.emit('startMatch')).ok).toBe(true);
    await waitFor(() => a.updates.some((u) => u.timedOutSeat === 0));
    await waitFor(() => b.updates.some((u) => u.timedOutSeat === 0));
    expect(lastState(a)!.seats[0]!.connected).toBe(true);
  });
});

describe('servidor socket.io: reconexao', () => {
  it('rejoin com o token certo devolve a visao do assento, sem eventos; token errado e codigo inexistente falham', async () => {
    const server = startServer();
    const { code, clients: cs, acks } = await roomWith(server.port, 1);
    const [a, b] = cs as [Client, Client];
    expect((await a.emit('startMatch')).ok).toBe(true);
    await waitFor(() => b.updates.length > 0);
    b.socket.disconnect();
    await waitFor(() => lastState(a)?.seats[1]?.connected === false);

    const back = await connect(server.port);
    expect(await back.emit('rejoin', { code, token: 'nao-e-o-token' })).toEqual({ ok: false, reason: INVALID_SESSION, code: 'INVALID_SESSION' });
    expect(await back.emit('rejoin', { code: 'ZZZZ', token: acks[1]!.token })).toEqual({ ok: false, reason: ROOM_GONE, code: 'ROOM_GONE' });
    expect(await back.emit('rejoin', { code, token: acks[1]!.token })).toEqual({ ok: true, seat: 1 });
    await waitFor(() => back.updates.length > 0);
    expect(back.updates[0]!.view.seat).toBe(1);
    expect(back.updates[0]!.events).toEqual([]);
    await waitFor(() => lastState(a)?.seats[1]?.connected === true);
    // The token is never sent to anyone again.
    for (const msg of [...a.raw, ...back.raw]) expect(msg).not.toContain(acks[1]!.token);
  });

  it('duas conexoes com o mesmo token: a antiga cai e so a nova recebe update', async () => {
    const server = startServer();
    const { code, clients: cs, acks } = await roomWith(server.port, 0);
    const old = cs[0]!;
    const fresh = await connect(server.port);
    expect(await fresh.emit('rejoin', { code, token: acks[0]!.token })).toEqual({ ok: true, seat: 0 });
    await waitFor(() => old.disconnected);
    await sleep(30);
    await waitFor(() => lastState(fresh)?.seats[0]?.connected === true);
    expect(lastState(fresh)!.seats[0]!.name).toBe('Ana');
    expect((await fresh.emit('startMatch')).ok).toBe(true);
    await waitFor(() => fresh.updates.length > 0);
    expect(fresh.updates[0]!.view.seat).toBe(0);
    expect(old.updates).toHaveLength(0);
  });
});

describe('servidor socket.io: entrada invalida', () => {
  it('acao malformada, de outro assento ou nextHand recebe ack de erro', async () => {
    const server = startServer();
    const { clients: cs } = await roomWith(server.port, 1);
    const [a, b] = cs as [Client, Client];
    const outside = await connect(server.port);
    expect((await outside.emit('action', { action: { type: 'requestBet', seat: 0 } })).ok).toBe(false);
    expect((await a.emit('startMatch')).ok).toBe(true);
    await waitFor(() => a.updates.length > 0 && b.updates.length > 0);
    const v = lastView(a)!;
    const mine = v.legal.find((x) => x.type === 'play' || x.type === 'playBlind') ?? v.legal[0];
    for (const payload of ['x', {}, null, 42, { action: 'x' }, { action: { type: 'nextHand' } }, { action: { ...mine, seat: 2 } }]) {
      const r = await b.emit('action', payload);
      expect(r.ok).toBe(false);
      expect(typeof r.reason).toBe('string');
    }
    expect((await a.emit('action', { action: { type: 'nextHand' } })).ok).toBe(false);
  });

  it('payload ruim em createRoom/joinRoom/rejoin ou sem ack nao derruba o servidor', async () => {
    const server = startServer();
    const outside = await connect(server.port);
    for (const ev of ['createRoom', 'joinRoom', 'rejoin']) {
      for (const p of ['x', null, 7, { name: 5 }, { code: 1, name: [], token: {} }]) {
        expect((await outside.emit(ev, p)).ok).toBe(false);
      }
    }
    outside.socket.emit('createRoom', { name: 'semAck' });
    outside.socket.emit('action', 'lixo');
    const still = await connect(server.port);
    expect((await still.emit('createRoom', { name: 'Ok' })).ok).toBe(true);
  });

  it('nome gigante e recusado e o mesmo socket segue funcionando', async () => {
    const server = startServer();
    const c = await connect(server.port);
    const r = await c.emit('createRoom', { name: 'a'.repeat(HUGE_NAME_LENGTH) });
    expect(r).toEqual({ ok: false, reason: fieldTooLong(FIELD_NAME), code: 'OTHER' });
    expect((await c.emit('createRoom', { name: 'Curto' })).ok).toBe(true);
  });

  it('mensagem acima do limite de bytes derruba so aquele socket', async () => {
    const server = startServer();
    const big = await connect(server.port);
    big.socket.emit('createRoom', { name: 'a'.repeat(MAX_MESSAGE_BYTES * 5) });
    await waitFor(() => big.disconnected);
    const other = await connect(server.port);
    expect((await other.emit('createRoom', { name: 'Ok' })).ok).toBe(true);
  });
});

describe('servidor socket.io: limites', () => {
  it('rajada de acoes passa do limite por segundo; o limite vale para todos os eventos e volta depois da janela', async () => {
    const clock = testClock();
    const server = startServer({ now: clock.now });
    const { clients: cs } = await roomWith(server.port, 0);
    const a = cs[0]!;
    const flood = MESSAGES_PER_SECOND + 20;
    // createRoom (in roomWith) already used one slot of this second.
    const overBudget = flood - (MESSAGES_PER_SECOND - 1);
    const results = await Promise.all(Array.from({ length: flood }, () => a.emit('action', { action: { type: 'nextHand' } })));
    expect(results.every((r) => !r.ok)).toBe(true);
    const limited = results.filter((r) => r.reason === TOO_MANY_MESSAGES);
    expect(limited.length).toBeLessThanOrEqual(overBudget);
    expect(limited.length).toBeGreaterThanOrEqual(overBudget - 6); // slack in case the burst straddles a second
    expect(await a.emit('startMatch')).toMatchObject({ reason: TOO_MANY_MESSAGES, code: 'TOO_MANY_MESSAGES' });
    clock.advance(1001);
    expect((await a.emit('startMatch')).ok).toBe(true);
  });

  it('o limite por socket vale tambem para eventos de sala', async () => {
    const server = startServer();
    const c = await connect(server.port);
    const flood = MESSAGES_PER_SECOND + 20;
    const results = await Promise.all(Array.from({ length: flood }, () => c.emit('joinRoom', 'lixo')));
    expect(results.filter((r) => r.reason === TOO_MANY_MESSAGES).length).toBeGreaterThanOrEqual(flood - MESSAGES_PER_SECOND - 5);
    const creates = await Promise.all(Array.from({ length: 5 }, () => c.emit('createRoom', { name: 'x' })));
    expect(creates.every((r) => !r.ok)).toBe(true);
  });

  it('limite de salas vira ack de servidor cheio', async () => {
    const server = startServer({ maxRooms: 2 });
    const [a, b, c] = [await connect(server.port), await connect(server.port), await connect(server.port)];
    expect((await a.emit('createRoom', { name: 'A' })).ok).toBe(true);
    expect((await b.emit('createRoom', { name: 'B' })).ok).toBe(true);
    expect(await c.emit('createRoom', { name: 'C' })).toEqual({ ok: false, reason: SERVER_FULL, code: failureCode(SERVER_FULL) });
  });

  it('sala de lobby sem humanos some na hora e libera a vaga', async () => {
    const server = startServer({ maxRooms: 2 });
    const [a, b, c] = [await connect(server.port), await connect(server.port), await connect(server.port)];
    const ra = await a.emit('createRoom', { name: 'A' });
    expect((await b.emit('createRoom', { name: 'B' })).ok).toBe(true);
    expect((await a.emit('leaveRoom')).ok).toBe(true);
    expect(await c.emit('joinRoom', { code: ra.code, name: 'C' })).toEqual({ ok: false, reason: ROOM_NOT_FOUND, code: failureCode(ROOM_NOT_FOUND) });
    expect((await c.emit('createRoom', { name: 'C' })).ok).toBe(true);
    // Disconnecting the last human of a lobby frees the room as well.
    b.socket.disconnect();
    await sleep(30);
    expect((await a.emit('createRoom', { name: 'A2' })).ok).toBe(true);
  });

  it('conexoes simultaneas por IP tem teto; ao sair uma, outra entra', async () => {
    const server = startServer();
    const many: Client[] = [];
    for (let i = 0; i < MAX_CONNECTIONS_PER_IP; i++) many.push(await connect(server.port));
    await expect(connect(server.port)).rejects.toThrow(TOO_MANY_CONNECTIONS);
    many[0]!.socket.disconnect();
    await sleep(30);
    const again = await connect(server.port);
    expect((await again.emit('createRoom', { name: 'ok' })).ok).toBe(true);
  });

  it('com 1 proxy confiavel, vale o ultimo IP do x-forwarded-for; o forjado a esquerda nao muda nada', async () => {
    const trusted = startServer({ trustProxyHops: 1 });
    for (let i = 0; i < MAX_CONNECTIONS_PER_IP; i++) await connect(trusted.port, { 'x-forwarded-for': `10.9.9.${i}, 203.0.113.7` });
    await expect(connect(trusted.port, { 'x-forwarded-for': '1.2.3.4, 203.0.113.7' })).rejects.toThrow(TOO_MANY_CONNECTIONS);
    const other = await connect(trusted.port, { 'x-forwarded-for': '203.0.113.7, 198.51.100.2' });
    expect(other.socket.connected).toBe(true);
  });

  it('WebSocket com Origin fora da lista e recusado; Origin permitida ou ausente conecta', async () => {
    const strict = startServer({ corsOrigin: ['https://ok.test'] });
    await expect(connect(strict.port, { origin: 'https://evil.test' })).rejects.toThrow();
    expect((await connect(strict.port, { origin: 'https://ok.test' })).socket.connected).toBe(true);
    expect((await connect(strict.port)).socket.connected).toBe(true);
  });

  it('sem proxy confiavel (0), o x-forwarded-for e ignorado', async () => {
    const plain = startServer({ trustProxyHops: 0 });
    for (let i = 0; i < MAX_CONNECTIONS_PER_IP; i++) await connect(plain.port, { 'x-forwarded-for': `198.51.100.${i}` });
    await expect(connect(plain.port, { 'x-forwarded-for': '192.0.2.99' })).rejects.toThrow(TOO_MANY_CONNECTIONS);
  });

  it('tentativas falhas de joinRoom/rejoin por IP tem teto por minuto', async () => {
    const clock = testClock();
    const server = startServer({ now: clock.now });
    const { code } = await roomWith(server.port, 0);
    const c = await connect(server.port);
    const d = await connect(server.port);
    const half = MAX_FAILED_ATTEMPTS_PER_MINUTE / 2;
    for (let i = 0; i < half; i++) expect((await c.emit('joinRoom', { code: 'ZZZZ', name: 'x' })).ok).toBe(false);
    for (let i = 0; i < half; i++) expect((await d.emit('rejoin', { code, token: 'errado' })).ok).toBe(false);
    expect(await c.emit('joinRoom', { code, name: 'certo' })).toEqual({ ok: false, reason: TOO_MANY_ATTEMPTS, code: failureCode(TOO_MANY_ATTEMPTS) });
    expect(await d.emit('rejoin', { code, token: 'x' })).toMatchObject({ reason: TOO_MANY_ATTEMPTS, code: 'TOO_MANY_ATTEMPTS' });
    clock.advance(61_000);
    expect((await c.emit('joinRoom', { code, name: 'certo' })).ok).toBe(true);
  });
});
