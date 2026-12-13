import { afterEach, describe, expect, it } from 'vitest';
import { io as ioClient, type Socket } from 'socket.io-client';
import { mulberry32, shuffle, type Action, type Card, type GameEvent, type PlayerView, type Seat, type Shuffler } from '@truco/engine';
import type { RoomSnapshot } from '@truco/protocol';
import { createGameServer } from '../src/net/createServer';

type Update = { view: PlayerView; events: GameEvent[] };
type AckResult = { ok: boolean; reason?: string; code?: string; token?: string; seat?: Seat };

interface Client {
  socket: Socket;
  updates: Update[];
  states: RoomSnapshot[];
  /** Every message received, serialized, to look for leaked tokens. */
  raw: string[];
  disconnected: boolean;
  emit(event: string, ...args: unknown[]): Promise<AckResult>;
}

const servers: Array<{ close(): Promise<void> }> = [];
const clients: Client[] = [];

afterEach(async () => {
  for (const c of clients.splice(0)) c.socket.disconnect();
  for (const s of servers.splice(0)) await s.close();
});

function testShuffler(seed = 11): Shuffler {
  const rng = mulberry32(seed);
  return (deck) => shuffle(deck, rng);
}

function startServer(extra: { roomTtlMs?: number; partnerWaitMs?: number } = {}) {
  const server = createGameServer({
    port: 0,
    corsOrigin: '*',
    botDelayMs: 0,
    nextHandDelayMs: 0,
    partnerWaitMs: extra.partnerWaitMs ?? 0,
    roomTtlMs: extra.roomTtlMs,
    shuffler: testShuffler(),
  });
  servers.push(server);
  return server;
}

async function connect(port: number): Promise<Client> {
  const socket = ioClient(`http://localhost:${port}`, { transports: ['websocket'], forceNew: true, reconnection: false });
  const c: Client = {
    socket,
    updates: [],
    states: [],
    raw: [],
    disconnected: false,
    emit: (event, ...args) => socket.timeout(3000).emitWithAck(event, ...args) as Promise<AckResult>,
  };
  socket.on('update', (u: Update) => {
    c.updates.push(u);
    c.raw.push(JSON.stringify(u));
  });
  socket.on('roomState', (s: RoomSnapshot) => {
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
  c.socket.on('update', (u: Update) => {
    const a = pick(u.view);
    if (a) void c.emit('action', { action: a }).catch(() => undefined);
  });
}

/** Cards `seat` may see of `target`: own, or the partner on an eleven hand for the eleven team. */
function maySee(seat: Seat, target: number, special: string, elevenTeam: number | null): boolean {
  if (special === 'iron') return false;
  if (target === seat) return true;
  return special === 'eleven' && elevenTeam === seat % 2 && target === (seat + 2) % 4;
}

function assertNoLeak(seat: Seat, updates: Update[]): void {
  let elevenTeam: number | null = null;
  for (const u of updates) {
    expect(u.view.seat).toBe(seat);
    for (const e of u.events) {
      if (e.type === 'handStarted') {
        elevenTeam = e.elevenTeam;
        e.hands.forEach((h: Card[] | null, t: number) => {
          if (!maySee(seat, t, e.special, e.elevenTeam)) expect(h).toBeNull();
        });
      }
    }
    u.view.hands.forEach((h, t) => {
      if (!maySee(seat, t, u.view.special, elevenTeam)) expect(h).toBeNull();
    });
  }
}

describe('servidor socket.io', () => {
  it('(i) GET /healthz devolve 200 ok', async () => {
    const server = startServer();
    const res = await fetch(`http://localhost:${server.port}/healthz`);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('ok');
  });

  it('(a) criar sala, 3 entram nos assentos 1, 2, 3; o 5o e recusado; sala inexistente da erro', async () => {
    const server = startServer();
    const { code, acks, clients: cs } = await roomWith(server.port, 3);
    expect(code).toMatch(/^[BCDFGHJKLMNPQRSTVWXZ]{4}$/);
    expect(acks.map((a) => a.seat)).toEqual([0, 1, 2, 3]);
    expect(acks.every((a) => typeof a.token === 'string' && a.token.length >= 16)).toBe(true);
    const fifth = await connect(server.port);
    const r = await fifth.emit('joinRoom', { code, name: 'Quinto' });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/cheia/);
    const missing = await fifth.emit('joinRoom', { code: 'ZZZZ', name: 'X' });
    expect(missing.ok).toBe(false);
    expect(missing.reason).toMatch(/não encontrada/);
    await waitFor(() => lastState(cs[0]!)?.seats.filter((s) => s.kind === 'human').length === 4);
    expect(lastState(cs[0]!)!.seats.map((s) => s.name)).toEqual(['Ana', 'P1', 'P2', 'P3']);
    // Nenhum roomState carrega tokens.
    const tokens = acks.map((a) => a.token!);
    for (const c of cs) for (const msg of c.raw) for (const t of tokens) expect(msg).not.toContain(t);
  });

  it('(b,c,h) 2 humanos + 2 bots jogam ate matchOver sem vazar cartas; revanche so pelo criador', async () => {
    const server = startServer();
    const { clients: cs, acks } = await roomWith(server.port, 1);
    const [a, b] = cs as [Client, Client];
    autoPlay(a);
    autoPlay(b);
    expect((await b.emit('startMatch')).ok).toBe(false); // so o criador inicia
    expect((await a.emit('startMatch')).ok).toBe(true);
    await waitFor(() => lastState(a)?.phase === 'playing');
    expect(lastState(a)!.seats.map((s) => s.kind)).toEqual(['human', 'human', 'bot', 'bot']);
    const late = await (await connect(server.port)).emit('joinRoom', { code: lastState(a)!.code, name: 'Tarde' });
    expect(late.ok).toBe(false);
    expect(late.reason).toMatch(/começou/);
    expect((await a.emit('rematch')).ok).toBe(false); // ainda nao terminou
    await waitFor(() => lastView(a)?.phase === 'matchOver' && lastView(b)?.phase === 'matchOver', 30000);
    await waitFor(() => lastState(a)?.phase === 'finished');
    expect(lastView(a)!.winner).not.toBeNull();

    assertNoLeak(0, a.updates);
    assertNoLeak(1, b.updates);
    const tokens = acks.map((x) => x.token!);
    for (const msg of a.raw) expect(msg).not.toContain(tokens[1]);
    for (const msg of b.raw) expect(msg).not.toContain(tokens[0]);

    const notCreator = await b.emit('rematch');
    expect(notCreator.ok).toBe(false);
    expect(lastState(a)!.phase).toBe('finished');
    const before = a.updates.length;
    expect((await a.emit('rematch')).ok).toBe(true);
    await waitFor(() => a.updates.length > before && lastState(a)?.phase === 'playing');
    const first = a.updates[before]!;
    expect(first.view.scores).toEqual([0, 0]);
    expect(first.events[0]?.type).toBe('handStarted');
  }, 60000);

  it('(d) rejoin com token certo devolve a visao do assento; token errado e codigo inexistente falham', async () => {
    const server = startServer();
    const { code, clients: cs, acks } = await roomWith(server.port, 1);
    const [a, b] = cs as [Client, Client];
    expect((await a.emit('startMatch')).ok).toBe(true);
    await waitFor(() => b.updates.length > 0);
    b.socket.disconnect();
    await waitFor(() => lastState(a)?.seats[1]?.connected === false);

    const back = await connect(server.port);
    const bad = await back.emit('rejoin', { code, token: 'nao-e-o-token' });
    expect(bad.ok).toBe(false);
    const noRoom = await back.emit('rejoin', { code: 'ZZZZ', token: acks[1]!.token });
    expect(noRoom.ok).toBe(false);
    const ok = await back.emit('rejoin', { code, token: acks[1]!.token });
    expect(ok).toEqual({ ok: true, seat: 1 });
    await waitFor(() => back.updates.length > 0);
    expect(back.updates[0]!.view.seat).toBe(1);
    expect(back.updates[0]!.events).toEqual([]);
    await waitFor(() => lastState(a)?.seats[1]?.connected === true);
    // O token nao e reenviado a ninguem.
    for (const msg of [...a.raw, ...back.raw]) expect(msg).not.toContain(acks[1]!.token);
  });

  it('(e) duas conexoes com o mesmo token: a antiga cai e so a nova recebe update', async () => {
    const server = startServer();
    const { code, clients: cs, acks } = await roomWith(server.port, 0);
    const old = cs[0]!;
    const fresh = await connect(server.port);
    const r = await fresh.emit('rejoin', { code, token: acks[0]!.token });
    expect(r).toEqual({ ok: true, seat: 0 });
    await waitFor(() => old.disconnected);
    await sleep(30);
    await waitFor(() => lastState(fresh)?.seats[0]?.connected === true);
    expect(lastState(fresh)!.seats[0]!.name).toBe('Ana');
    expect((await fresh.emit('startMatch')).ok).toBe(true);
    await waitFor(() => fresh.updates.length > 0);
    expect(fresh.updates[0]!.view.seat).toBe(0);
    expect(old.updates).toHaveLength(0);
  });

  it('(f) acao malformada, de outro assento ou nextHand recebe ack de erro e o servidor segue', async () => {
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
    const r = await a.emit('action', { action: { type: 'nextHand' } });
    expect(r.ok).toBe(false);
    // Payloads ruins nos outros eventos tambem nao derrubam.
    for (const ev of ['createRoom', 'joinRoom', 'rejoin']) {
      for (const p of ['x', null, 7, { name: 5 }, { code: 1, name: [], token: {} }]) {
        expect((await outside.emit(ev, p)).ok).toBe(false);
      }
    }
    // Sem callback de ack: nada quebra.
    outside.socket.emit('createRoom', { name: 'semAck' });
    outside.socket.emit('action', 'lixo');
    const still = await connect(server.port);
    expect((await still.emit('createRoom', { name: 'Ok' })).ok).toBe(true);
  });

  it('(g) criador sai no lobby e o roomState mostra o novo criador', async () => {
    const server = startServer();
    const { clients: cs } = await roomWith(server.port, 2);
    const [a, b, c] = cs as [Client, Client, Client];
    a.socket.disconnect();
    await waitFor(() => lastState(b)?.seats.filter((s) => s.kind === 'human').length === 2);
    const s = lastState(b)!;
    expect(s.creatorSeat).toBe(0);
    expect(s.seats[0]!.name).toBe('P1');
    expect(s.seats[1]!.name).toBe('P2');
    expect((await c.emit('startMatch')).ok).toBe(false);
    expect((await b.emit('startMatch')).ok).toBe(true);
  });

  it('(j) nome de 10 000 caracteres e recusado e o servidor segue de pe', async () => {
    const server = startServer();
    const c = await connect(server.port);
    const r = await c.emit('createRoom', { name: 'a'.repeat(10000) });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/nome/i);
    expect((await c.emit('createRoom', { name: 'Curto' })).ok).toBe(true);
  });

  it('mensagem acima do limite derruba so aquele socket', async () => {
    const server = startServer();
    const big = await connect(server.port);
    big.socket.emit('createRoom', { name: 'a'.repeat(50000) });
    await waitFor(() => big.disconnected);
    const other = await connect(server.port);
    expect((await other.emit('createRoom', { name: 'Ok' })).ok).toBe(true);
  });

  it('limite de 40 acoes por segundo por socket', async () => {
    const server = startServer();
    const { clients: cs } = await roomWith(server.port, 0);
    const a = cs[0]!;
    const results = await Promise.all(
      Array.from({ length: 60 }, () => a.emit('action', { action: { type: 'nextHand' } })),
    );
    expect(results.every((r) => !r.ok)).toBe(true);
    const limited = results.filter((r) => /muitas/i.test(r.reason ?? ''));
    expect(limited.length).toBeGreaterThanOrEqual(15);
    expect(limited.length).toBeLessThanOrEqual(20);
    // Outros eventos seguem respondendo.
    expect((await a.emit('startMatch')).ok).toBe(true);
  });

  it('sala sem conexoes e apagada apos o ttl', async () => {
    const server = startServer({ roomTtlMs: 30 });
    const { code, clients: cs } = await roomWith(server.port, 0);
    expect((await cs[0]!.emit('startMatch')).ok).toBe(true);
    cs[0]!.socket.disconnect();
    await sleep(250);
    const c = await connect(server.port);
    const r = await c.emit('joinRoom', { code, name: 'Tarde' });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/não encontrada/);
  });

  it('leaveRoom no lobby libera o assento', async () => {
    const server = startServer();
    const { clients: cs } = await roomWith(server.port, 1);
    const [a, b] = cs as [Client, Client];
    expect((await b.emit('leaveRoom')).ok).toBe(true);
    await waitFor(() => lastState(a)?.seats[1]?.kind === 'empty');
    expect((await b.emit('createRoom', { name: 'Nova' })).ok).toBe(true);
  });
});
