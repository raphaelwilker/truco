import { describe, expect, it } from 'vitest';
import { createDeck, manilhasNaMao, partnerOf, SEAT_COUNT, type Card } from '@truco/engine';
import { sequenceShuffler } from './helpers';
import { failureCode, INVALID_SIGNAL, NO_HAND_IN_PROGRESS, NOT_IN_ROOM, SIGNAL_TOO_FAST } from '../src/messages';
import { autoPlay, connect, lastState, lastView, roomWith, sleep, startServer, testClock, waitFor, type Client } from './socketHarness';

/** Just past the two-second signal window. */
const SIGNAL_WINDOW_PASSED_MS = 2001;
/** Long enough that a finished hand stays in `handOver` for the whole test. */
const LONG_NEXT_HAND_DELAY_MS = 60_000;
/** Time for a wrongly delivered signal to show up before asserting that nothing arrived. */
const DELIVERY_GRACE_MS = 100;
const MATCH_TIMEOUT_MS = 30_000;
/** Short bot signal spacing so the test does not wait. */
const BOT_SIGNAL_SPACING_MS = 20;
const FULL_MATCH_TEST_TIMEOUT_MS = 60_000;

const ok = { ok: true };
const fail = (reason: string) => ({ ok: false, reason, code: failureCode(reason) });

/** Four humans, match started and the first hand dealt to everyone. */
async function fourHumansPlaying(extra: Parameters<typeof startServer>[0] = {}) {
  const server = startServer(extra);
  const room = await roomWith(server.port, SEAT_COUNT - 1);
  const cs = room.clients as [Client, Client, Client, Client];
  expect((await cs[0].emit('startMatch')).ok).toBe(true);
  for (const c of cs) await waitFor(() => lastView(c)?.phase === 'inHand');
  return { server, ...room, clients: cs };
}

describe('sinais entre parceiros', () => {
  it('so o parceiro recebe o sinal; o remetente e os adversarios nao recebem nada', async () => {
    const { clients: cs } = await fourHumansPlaying();
    expect(await cs[0].emit('signal', { suit: 'clubs' })).toEqual(ok);
    await waitFor(() => cs[2].signals.length === 1);
    expect(cs[2].signals).toEqual([{ from: 0, suit: 'clubs' }]);
    await sleep(DELIVERY_GRACE_MS);
    for (const c of [cs[0], cs[1], cs[3]]) expect(c.signals).toEqual([]);
  });

  it('naipe invalido ou nao-string e recusado', async () => {
    const { clients: cs } = await fourHumansPlaying();
    for (const suit of ['ouros', 'Clubs', '', 3, null, undefined, { s: 'clubs' }]) {
      expect(await cs[1].emit('signal', { suit })).toEqual(fail(INVALID_SIGNAL));
    }
    expect(cs[3].signals).toEqual([]);
  });

  it('sem mao em andamento (lobby) e recusado; fora de sala e NOT_IN_ROOM', async () => {
    const server = startServer();
    const { clients: cs } = await roomWith(server.port, 1);
    expect(await cs[0]!.emit('signal', { suit: 'hearts' })).toEqual(fail(NO_HAND_IN_PROGRESS));
    const outside = await connect(server.port);
    expect(await outside.emit('signal', { suit: 'hearts' })).toEqual(fail(NOT_IN_ROOM));
  });

  it('entre maos (handOver) e recusado', async () => {
    const server = startServer({ nextHandDelayMs: LONG_NEXT_HAND_DELAY_MS });
    const room = await roomWith(server.port, SEAT_COUNT - 1);
    const cs = room.clients;
    for (const c of cs) autoPlay(c);
    expect((await cs[0]!.emit('startMatch')).ok).toBe(true);
    await waitFor(() => lastView(cs[0]!)?.phase === 'handOver', MATCH_TIMEOUT_MS);
    expect(await cs[0]!.emit('signal', { suit: 'spades' })).toEqual(fail(NO_HAND_IN_PROGRESS));
  });

  it('depois do fim da partida e recusado', async () => {
    const server = startServer();
    const { clients: cs } = await roomWith(server.port, 0);
    const [a] = cs as [Client];
    autoPlay(a);
    expect((await a.emit('startMatch')).ok).toBe(true);
    await waitFor(() => lastState(a)?.phase === 'finished', MATCH_TIMEOUT_MS);
    expect(await a.emit('signal', { suit: 'spades' })).toEqual(fail(NO_HAND_IN_PROGRESS));
  }, FULL_MATCH_TEST_TIMEOUT_MS);

  it('vale fora da vez do remetente', async () => {
    const { clients: cs } = await fourHumansPlaying();
    const turn = lastView(cs[0])!.turn;
    expect(turn).not.toBeNull();
    const sender = turn === 0 ? 1 : 0; // any seat but the one to play
    expect(sender).not.toBe(turn);
    expect(await cs[sender].emit('signal', { suit: 'diamonds' })).toEqual(ok);
    const partner = cs[partnerOf(sender)];
    await waitFor(() => partner.signals.length === 1);
    expect(partner.signals[0]).toEqual({ from: sender, suit: 'diamonds' });
  });

  it('1 sinal a cada 2 s por pessoa, mesmo depois de reconectar; os outros nao sao afetados', async () => {
    const clock = testClock();
    const { server, code, acks, clients: cs } = await fourHumansPlaying({ now: clock.now });
    expect(await cs[0].emit('signal', { suit: 'clubs' })).toEqual(ok);
    expect(await cs[0].emit('signal', { suit: 'hearts' })).toEqual(fail(SIGNAL_TOO_FAST));
    expect(await cs[1].emit('signal', { suit: 'hearts' })).toEqual(ok);
    const back = await connect(server.port);
    expect(await back.emit('rejoin', { code, token: acks[0]!.token })).toEqual({ ok: true, seat: 0 });
    expect(await back.emit('signal', { suit: 'hearts' })).toEqual(fail(SIGNAL_TOO_FAST));
    clock.advance(SIGNAL_WINDOW_PASSED_MS);
    expect(await back.emit('signal', { suit: 'hearts' })).toEqual(ok);
    await waitFor(() => cs[2].signals.length === 2);
    expect(cs[2].signals.map((s) => s.suit)).toEqual(['clubs', 'hearts']);
  });

  it('sair e voltar pela mesma conexao nao renova o limite de sinais', async () => {
    const clock = testClock();
    const { code, acks, clients: cs } = await fourHumansPlaying({ now: clock.now });
    expect(await cs[0].emit('signal', { suit: 'clubs' })).toEqual(ok);
    expect((await cs[0].emit('leaveRoom')).ok).toBe(true);
    expect(await cs[0].emit('rejoin', { code, token: acks[0]!.token })).toEqual({ ok: true, seat: 0 });
    expect(await cs[0].emit('signal', { suit: 'hearts' })).toEqual(fail(SIGNAL_TOO_FAST));
    clock.advance(SIGNAL_WINDOW_PASSED_MS);
    expect(await cs[0].emit('signal', { suit: 'hearts' })).toEqual(ok);
  });

  it('parceiro bot: ack ok e ninguem recebe', async () => {
    const server = startServer();
    const { clients: cs } = await roomWith(server.port, 1);
    const [a, b] = cs as [Client, Client];
    expect((await a.emit('startMatch')).ok).toBe(true);
    await waitFor(() => lastView(a)?.phase === 'inHand');
    expect(await a.emit('signal', { suit: 'clubs' })).toEqual(ok);
    await sleep(DELIVERY_GRACE_MS);
    expect(a.signals).toEqual([]);
    expect(b.signals).toEqual([]);
  });

  it('parceiro humano desconectado: ack ok e ninguem recebe', async () => {
    const { clients: cs } = await fourHumansPlaying();
    cs[2].socket.disconnect();
    await waitFor(() => lastState(cs[0])?.seats[2]?.connected === false);
    expect(await cs[0].emit('signal', { suit: 'clubs' })).toEqual(ok);
    await sleep(DELIVERY_GRACE_MS);
    for (const c of cs) expect(c.signals).toEqual([]);
  });
});

describe('sinais do bot parceiro (servidor)', () => {
  it('o humano recebe os naipes das manilhas do bot parceiro; o humano adversario nao recebe nenhum deles', async () => {
    const decks: Card[][] = [];
    // First seed whose first deal gives seat 2 a manilha.
    let seed = 1;
    for (; ; seed++) {
      const probe: Card[][] = [];
      sequenceShuffler(seed, (d) => probe.push(d))(createDeck());
      if (manilhasNaMao(probe[0]!.slice(6, 9), probe[0]![12]!).length > 0) break;
    }
    const server = startServer({ shuffler: sequenceShuffler(seed, (d) => decks.push(d)), botSignalSpacingMs: BOT_SIGNAL_SPACING_MS });
    const { clients: cs } = await roomWith(server.port, 1);
    const [a, b] = cs as [Client, Client];
    expect((await a.emit('startMatch')).ok).toBe(true);
    await waitFor(() => decks.length > 0);
    const expected = manilhasNaMao(decks[0]!.slice(6, 9), decks[0]![12]!);
    await waitFor(() => a.signals.length === expected.length);
    expect(a.signals).toEqual(expected.map((suit) => ({ from: 2, suit })));
    await sleep(DELIVERY_GRACE_MS);
    // Seat 1 is seat 2's opponent: it may only hear from its own partner, the bot at seat 3.
    expect(b.signals.every((m) => m.from === 3)).toBe(true);
    expect(a.signals).toHaveLength(expected.length);
  });
});
