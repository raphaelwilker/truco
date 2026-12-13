import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMatch, viewFor, type Seat } from '@truco/engine';
import type { GameUpdate, RoomStateMessage } from '@truco/protocol';
import { NetworkSession, RECONNECT_GIVE_UP_MS, lobbyDroppedMessage, type SessionStatus } from '../src/network/NetworkSession';
import { loadSession, saveSession } from '../src/network/storedSession';
import { FakeSocket } from './fakeSocket';

function memoryStorage(): void {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
}

function roomState(phase: RoomStateMessage['phase'], yourSeat: Seat = 0): RoomStateMessage {
  return {
    code: 'BCDF',
    phase,
    creatorSeat: 0,
    yourSeat,
    seats: [0, 1, 2, 3].map((s) => ({ seat: s as Seat, name: s === 0 ? 'Ana' : '', kind: s === 0 ? 'human' : 'empty', connected: s === 0 })),
  };
}

function update(seat: Seat = 0): GameUpdate {
  return { view: viewFor(createMatch({ seed: 1 }).state, seat), events: [] };
}

/** A session that created room BCDF (token "tok") on a fake socket. */
async function inRoom(): Promise<{ socket: FakeSocket; session: NetworkSession; statuses: SessionStatus[] }> {
  const socket = new FakeSocket();
  const session = new NetworkSession({ socketFactory: () => socket });
  const statuses: SessionStatus[] = [];
  session.onStatus((s) => statuses.push(s));
  await session.connect();
  const created = session.createRoom('Ana');
  socket.lastAck('createRoom')({ ok: true, code: 'BCDF', token: 'tok', seat: 0 });
  await created;
  return { socket, session, statuses };
}

const rejoins = (socket: FakeSocket) => socket.emitted.filter((e) => e.event === 'rejoin');

beforeEach(() => {
  memoryStorage();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('NetworkSession room state', () => {
  it('keeps the last roomState for scenes that open later', async () => {
    const { socket, session } = await inRoom();
    expect(session.lastRoom).toBeNull();
    socket.fire('roomState', roomState('lobby'));
    expect(session.lastRoom?.phase).toBe('lobby');
    expect(session.code).toBe('BCDF');
  });

  it('a new match (phase becomes playing) drops updates left over from the previous one', async () => {
    const { socket, session } = await inRoom();
    socket.fire('roomState', roomState('finished'));
    socket.fire('update', update()); // tail of the old match, nobody attached
    expect(session.hasUnclaimedUpdates).toBe(true);
    socket.fire('roomState', roomState('playing'));
    expect(session.hasUnclaimedUpdates).toBe(false);
    socket.fire('update', update());
    expect(session.hasUnclaimedUpdates).toBe(true);
    socket.fire('roomState', roomState('playing')); // still the same match: nothing dropped
    expect(session.hasUnclaimedUpdates).toBe(true);
  });

  it('hasRunningMatchUpdate ignores leftover matchOver views', async () => {
    const { socket, session } = await inRoom();
    const over = update();
    over.view = { ...over.view, phase: 'matchOver' };
    socket.fire('update', over);
    expect(session.hasUnclaimedUpdates).toBe(true);
    expect(session.hasRunningMatchUpdate).toBe(false);
    socket.fire('update', update());
    expect(session.hasRunningMatchUpdate).toBe(true);
  });
});

describe('NetworkSession reconnection', () => {
  it('a dropped connection reports reconnecting, then rejoins with the token when socket.io reconnects', async () => {
    const { socket, session, statuses } = await inRoom();
    socket.drop();
    expect(statuses).toEqual([{ kind: 'reconnecting' }]);
    expect(session.status.kind).toBe('reconnecting');
    socket.reconnect();
    expect(rejoins(socket)).toHaveLength(1);
    expect(rejoins(socket)[0]!.args[0]).toEqual({ code: 'BCDF', token: 'tok' });
    socket.lastAck('rejoin')({ ok: true, seat: 0 });
    await vi.waitFor(() => expect(session.status.kind).toBe('online'));
    expect(statuses.at(-1)).toEqual({ kind: 'online' });
  });

  it('a rejoin refused as INVALID_SESSION (outside the lobby) ends the session: lost, stored session cleared, socket closed', async () => {
    const { socket, session, statuses } = await inRoom();
    expect(loadSession()?.token).toBe('tok');
    socket.drop();
    socket.reconnect();
    socket.lastAck('rejoin')({ ok: false, reason: 'Sessão inválida.', code: 'INVALID_SESSION' });
    await vi.waitFor(() => expect(session.status.kind).toBe('lost'));
    expect(statuses.at(-1)).toEqual({ kind: 'lost', reason: 'Sessão inválida.' });
    expect(loadSession()).toBeNull();
    expect(socket.connected).toBe(false);
  });

  it('a refused rejoin does not clear a stored session that belongs to another room', async () => {
    const { socket, session } = await inRoom();
    saveSession({ code: 'ZZZZ', token: 'other', name: 'Bia' });
    socket.drop();
    socket.reconnect();
    socket.lastAck('rejoin')({ ok: false, reason: 'Sessão inválida.', code: 'INVALID_SESSION' });
    await vi.waitFor(() => expect(session.status.kind).toBe('lost'));
    expect(loadSession()?.code).toBe('ZZZZ');
  });

  it('ROOM_GONE also clears the stored session', async () => {
    const { socket, session } = await inRoom();
    socket.fire('roomState', roomState('playing'));
    socket.drop();
    socket.reconnect();
    socket.lastAck('rejoin')({ ok: false, reason: 'Sala não encontrada.', code: 'ROOM_GONE' });
    await vi.waitFor(() => expect(session.status.kind).toBe('lost'));
    expect(loadSession()).toBeNull();
  });

  it('other refusals (rate limit, internal error, no code) end the session but keep the stored token', async () => {
    for (const code of ['TOO_MANY_ATTEMPTS', 'TOO_MANY_MESSAGES', 'INTERNAL_ERROR', undefined]) {
      const { socket, session, statuses } = await inRoom();
      socket.drop();
      socket.reconnect();
      socket.lastAck('rejoin')({ ok: false, reason: 'espere', ...(code ? { code } : {}) });
      await vi.waitFor(() => expect(session.status.kind).toBe('lost'));
      expect(statuses.at(-1)).toEqual({ kind: 'lost', reason: 'espere' });
      expect(loadSession()?.token).toBe('tok');
    }
  });

  it('a lobby drop: INVALID_SESSION makes it enter the room again with the same name and stay online', async () => {
    const { socket, session, statuses } = await inRoom();
    socket.fire('roomState', roomState('lobby'));
    socket.drop();
    socket.reconnect();
    socket.lastAck('rejoin')({ ok: false, reason: 'Sessão inválida.', code: 'INVALID_SESSION' });
    await vi.waitFor(() => expect(socket.emitted.filter((e) => e.event === 'joinRoom')).toHaveLength(1));
    expect(socket.emitted.find((e) => e.event === 'joinRoom')!.args[0]).toEqual({ code: 'BCDF', name: 'Ana' });
    socket.lastAck('joinRoom')({ ok: true, code: 'BCDF', token: 'tok2', seat: 1 });
    await vi.waitFor(() => expect(session.status.kind).toBe('online'));
    expect(statuses.at(-1)).toEqual({ kind: 'online' });
    expect(loadSession()).toEqual({ code: 'BCDF', token: 'tok2', name: 'Ana' });
    expect(session.seat).toBe(1);
    // a later drop rejoins with the new token
    socket.drop();
    socket.reconnect();
    expect(rejoins(socket).at(-1)!.args[0]).toEqual({ code: 'BCDF', token: 'tok2' });
  });

  it('a lobby drop where entering again fails: lost with the "saiu da sala" message and the code to prefill', async () => {
    const { socket, session, statuses } = await inRoom();
    socket.fire('roomState', roomState('lobby'));
    socket.drop();
    socket.reconnect();
    socket.lastAck('rejoin')({ ok: false, reason: 'Sessão inválida.', code: 'INVALID_SESSION' });
    await vi.waitFor(() => expect(socket.emitted.some((e) => e.event === 'joinRoom')).toBe(true));
    socket.lastAck('joinRoom')({ ok: false, reason: 'A sala está cheia.', code: 'ROOM_FULL' });
    await vi.waitFor(() => expect(session.status.kind).toBe('lost'));
    expect(statuses.at(-1)).toEqual({ kind: 'lost', reason: lobbyDroppedMessage('BCDF'), prefillCode: 'BCDF' });
    expect(loadSession()).toBeNull();
  });

  it('recoverSeat (menu "Voltar para a sala"): INVALID_SESSION tries to enter again; a started match keeps the server reason', async () => {
    const socket = new FakeSocket();
    const session = new NetworkSession({ socketFactory: () => socket });
    await session.connect();
    saveSession({ code: 'BCDF', token: 'tok', name: 'Ana' });
    const r = session.recoverSeat('BCDF', 'tok', 'Ana', { rejoinLobbyByName: true });
    socket.lastAck('rejoin')({ ok: false, reason: 'Sessão inválida.', code: 'INVALID_SESSION' });
    await vi.waitFor(() => expect(socket.emitted.some((e) => e.event === 'joinRoom')).toBe(true));
    socket.lastAck('joinRoom')({ ok: false, reason: 'A partida já começou.', code: 'MATCH_ALREADY_STARTED' });
    expect(await r).toEqual({ ok: false, reason: 'Sessão inválida.', dead: true });
    expect(loadSession()).toBeNull();
  });

  it('recoverSeat keeps the stored session on a non-fatal refusal', async () => {
    const socket = new FakeSocket();
    const session = new NetworkSession({ socketFactory: () => socket });
    await session.connect();
    saveSession({ code: 'BCDF', token: 'tok', name: 'Ana' });
    const r = session.recoverSeat('BCDF', 'tok', 'Ana', { rejoinLobbyByName: true });
    socket.lastAck('rejoin')({ ok: false, reason: 'muitas tentativas', code: 'TOO_MANY_ATTEMPTS' });
    expect(await r).toEqual({ ok: false, reason: 'muitas tentativas', dead: false });
    expect(socket.emitted.some((e) => e.event === 'joinRoom')).toBe(false);
    expect(loadSession()?.token).toBe('tok');
  });

  it('the server closing this connection (seat taken by another tab) is lost at once, with no rejoin', async () => {
    const { socket, session, statuses } = await inRoom();
    socket.drop('io server disconnect');
    expect(statuses.at(-1)?.kind).toBe('lost');
    expect((statuses.at(-1) as { reason: string }).reason).toMatch(/outra aba/);
    socket.reconnect();
    expect(rejoins(socket)).toHaveLength(0);
    expect(loadSession()?.token).toBe('tok'); // the other tab still uses it
    expect(session.code).toBeNull();
  });

  it('gives up after RECONNECT_GIVE_UP_MS without a connection', async () => {
    const { socket, session, statuses } = await inRoom();
    vi.useFakeTimers();
    socket.drop();
    vi.advanceTimersByTime(RECONNECT_GIVE_UP_MS - 1);
    expect(session.status.kind).toBe('reconnecting');
    vi.advanceTimersByTime(1);
    expect(statuses.at(-1)?.kind).toBe('lost');
    expect(loadSession()?.token).toBe('tok'); // "Voltar para a sala" can still try later
    socket.reconnect();
    expect(rejoins(socket)).toHaveLength(0);
  });

  it('leave() is not a drop: no reconnecting status and no rejoin', async () => {
    const { socket, session, statuses } = await inRoom();
    session.leave();
    socket.reconnect();
    expect(statuses).toEqual([]);
    expect(rejoins(socket)).toHaveLength(0);
  });

  it('a drop outside a room reports nothing', async () => {
    const socket = new FakeSocket();
    const session = new NetworkSession({ socketFactory: () => socket });
    const statuses: SessionStatus[] = [];
    session.onStatus((s) => statuses.push(s));
    await session.connect();
    socket.drop();
    socket.reconnect();
    expect(statuses).toEqual([]);
  });

  it('a rejoin that fails because the connection fell again keeps waiting for the next reconnection', async () => {
    const { socket, session } = await inRoom();
    socket.drop();
    socket.reconnect();
    socket.drop(); // pending rejoin settles with "conexão perdida"
    await Promise.resolve();
    expect(session.status.kind).toBe('reconnecting');
    socket.reconnect();
    expect(rejoins(socket)).toHaveLength(2);
    socket.lastAck('rejoin')({ ok: true, seat: 0 });
    await vi.waitFor(() => expect(session.status.kind).toBe('online'));
  });

  it('rejoin from the menu (resume) records the room so a later drop rejoins too', async () => {
    const socket = new FakeSocket();
    const session = new NetworkSession({ socketFactory: () => socket });
    await session.connect();
    const r = session.rejoin('BCDF', 'tok');
    socket.lastAck('rejoin')({ ok: true, seat: 2 });
    await r;
    expect(session.code).toBe('BCDF');
    socket.drop();
    socket.reconnect();
    expect(rejoins(socket)).toHaveLength(2);
  });
});
