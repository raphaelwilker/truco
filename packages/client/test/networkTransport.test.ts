import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMatch, viewFor, type Action, type PlayerView, type Seat } from '@truco/engine';
import type { GameUpdate } from '@truco/protocol';
import { NetworkSession, type SessionSocket } from '../src/network/NetworkSession';
import { ACK_TIMEOUT_MS } from '../src/network/NetworkTransport';

type Handler = (...args: unknown[]) => void;

/** Minimal stand-in for a socket.io client socket: records emits, lets the test fire server events. */
class FakeSocket implements SessionSocket {
  connected = false;
  readonly emitted: Array<{ event: string; args: unknown[] }> = [];
  private handlers = new Map<string, Handler[]>();

  on(event: string, fn: Handler): this {
    this.handlers.set(event, [...(this.handlers.get(event) ?? []), fn]);
    return this;
  }
  off(event: string, fn?: Handler): this {
    if (!fn) this.handlers.delete(event);
    else this.handlers.set(event, (this.handlers.get(event) ?? []).filter((h) => h !== fn));
    return this;
  }
  emit(event: string, ...args: unknown[]): this {
    this.emitted.push({ event, args });
    return this;
  }
  connect(): this {
    this.connected = true;
    this.fire('connect');
    return this;
  }
  disconnect(): this {
    this.connected = false;
    this.fire('disconnect', 'io client disconnect');
    return this;
  }
  fire(event: string, ...args: unknown[]): void {
    for (const h of [...(this.handlers.get(event) ?? [])]) h(...args);
  }
  listenerCount(event: string): number {
    return this.handlers.get(event)?.length ?? 0;
  }
  /** The ack callback of the last emit of `event`. */
  lastAck(event: string): (a: unknown) => void {
    const e = [...this.emitted].reverse().find((x) => x.event === event);
    const cb = e?.args[e.args.length - 1];
    if (typeof cb !== 'function') throw new Error(`no ack for ${event}`);
    return cb as (a: unknown) => void;
  }
}

/** A real update as the server sends it to `seat`. */
function serverUpdate(seat: Seat, seed = 1): GameUpdate {
  const m = createMatch({ seed });
  return { view: viewFor(m.state, seat), events: [] };
}

async function connected(): Promise<{ socket: FakeSocket; session: NetworkSession }> {
  const socket = new FakeSocket();
  const session = new NetworkSession({ socketFactory: () => socket });
  await session.connect();
  return { socket, session };
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('NetworkTransport', () => {
  it('delivers a server update in screen perspective: seat 1 viewer becomes screen seat 0', async () => {
    const { socket, session } = await connected();
    const t = session.transport();
    const got: GameUpdate[] = [];
    t.onUpdate((u) => got.push(u));
    t.start();
    const raw = serverUpdate(1);
    socket.fire('update', raw);
    expect(got).toHaveLength(1);
    expect(got[0]!.view.seat).toBe(0);
    // the viewer's own hand is at screen seat 0
    expect(got[0]!.view.hands[0]).toEqual(raw.view.hands[1]);
    expect(got[0]!.view.hands[1]).toBeNull();
  });

  it('converts events with the viewer seat', async () => {
    const { socket, session } = await connected();
    const t = session.transport();
    const got: GameUpdate[] = [];
    t.onUpdate((u) => got.push(u));
    t.start();
    const raw = serverUpdate(1);
    socket.fire('update', { view: raw.view, events: [{ type: 'cardPlayed', seat: 1, card: { rank: 'A', suit: 'spades' }, faceDown: false }] });
    expect(got[0]!.events[0]).toMatchObject({ type: 'cardPlayed', seat: 0 });
  });

  it('buffers updates that arrive before start() and flushes them at start()', async () => {
    const { socket, session } = await connected();
    const t = session.transport();
    const got: GameUpdate[] = [];
    t.onUpdate((u) => got.push(u));
    socket.fire('update', serverUpdate(2));
    expect(got).toHaveLength(0);
    t.start();
    expect(got).toHaveLength(1);
    expect(got[0]!.view.seat).toBe(0);
  });

  it('an update that arrives before transport() is created still reaches it (lobby switches scenes on it)', async () => {
    const { socket, session } = await connected();
    let seen = 0;
    session.onUpdate(() => seen++);
    socket.fire('update', serverUpdate(3));
    expect(seen).toBe(1);
    const t = session.transport();
    const got: GameUpdate[] = [];
    t.onUpdate((u) => got.push(u));
    t.start();
    expect(got).toHaveLength(1);
  });

  it('a transport created inside a session onUpdate callback receives that same update', async () => {
    const { socket, session } = await connected();
    const got: GameUpdate[] = [];
    session.onUpdate(() => {
      const t = session.transport();
      t.onUpdate((u) => got.push(u));
      t.start();
    });
    socket.fire('update', serverUpdate(1));
    expect(got).toHaveLength(1);
  });

  it('send converts a screen action to server seats and resolves with the ack', async () => {
    const { socket, session } = await connected();
    const t = session.transport();
    t.start();
    socket.fire('update', serverUpdate(1));
    const action: Action = { type: 'fold', seat: 0 };
    const p = t.send(action);
    const sent = socket.emitted.find((e) => e.event === 'action')!;
    expect(sent.args[0]).toEqual({ action: { type: 'fold', seat: 1 } });
    socket.lastAck('action')({ ok: true });
    await expect(p).resolves.toEqual({ ok: true });
  });

  it('an {ok:false} ack resolves with ok:false and the reason', async () => {
    const { socket, session } = await connected();
    const t = session.transport();
    t.start();
    socket.fire('update', serverUpdate(1));
    const p = t.send({ type: 'fold', seat: 0 });
    socket.lastAck('action')({ ok: false, reason: 'não é a sua vez' });
    await expect(p).resolves.toEqual({ ok: false, reason: 'não é a sua vez' });
  });

  it('no ack within 5 s resolves ok:false; a late ack is ignored', async () => {
    vi.useFakeTimers();
    const { socket, session } = await connected();
    const t = session.transport();
    t.start();
    socket.fire('update', serverUpdate(1));
    const p = t.send({ type: 'fold', seat: 0 });
    expect(ACK_TIMEOUT_MS).toBe(5000);
    vi.advanceTimersByTime(4999);
    let settled = false;
    void p.then(() => (settled = true));
    await Promise.resolve();
    expect(settled).toBe(false);
    vi.advanceTimersByTime(1);
    const r = await p;
    expect(r.ok).toBe(false);
    expect(() => socket.lastAck('action')({ ok: true })).not.toThrow();
    await expect(p).resolves.toEqual(r);
  });

  it('send before any update or while disconnected resolves ok:false without emitting', async () => {
    const { socket, session } = await connected();
    const t = session.transport();
    t.start();
    await expect(t.send({ type: 'fold', seat: 0 })).resolves.toMatchObject({ ok: false });
    socket.fire('update', serverUpdate(1));
    socket.connected = false;
    await expect(t.send({ type: 'fold', seat: 0 })).resolves.toMatchObject({ ok: false });
    expect(socket.emitted.filter((e) => e.event === 'action')).toHaveLength(0);
  });

  it('stop() prevents further deliveries and does not close the session', async () => {
    const { socket, session } = await connected();
    const t = session.transport();
    const got: GameUpdate[] = [];
    t.onUpdate((u) => got.push(u));
    t.start();
    socket.fire('update', serverUpdate(1));
    t.stop();
    socket.fire('update', serverUpdate(1));
    expect(got).toHaveLength(1);
    expect(socket.connected).toBe(true);
    // the session still hears updates; a later transport gets them
    const t2 = session.transport();
    const got2: GameUpdate[] = [];
    t2.onUpdate((u) => got2.push(u));
    t2.start();
    expect(got2).toHaveLength(1);
  });

  it('a throwing listener does not stop later listeners', async () => {
    const { socket, session } = await connected();
    const t = session.transport();
    const got: PlayerView[] = [];
    t.onUpdate(() => {
      throw new Error('boom');
    });
    t.onUpdate((u) => got.push(u.view));
    t.start();
    expect(() => socket.fire('update', serverUpdate(1))).not.toThrow();
    expect(got).toHaveLength(1);
  });
});

describe('NetworkSession', () => {
  it('createRoom resolves with the ack, records the seat and saves the session', async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
    try {
      const { socket, session } = await connected();
      const p = session.createRoom('Ana');
      expect(socket.emitted.at(-1)!.args[0]).toEqual({ name: 'Ana' });
      socket.lastAck('createRoom')({ ok: true, code: 'BCDF', token: 'tok', seat: 0 });
      await expect(p).resolves.toEqual({ ok: true, code: 'BCDF', token: 'tok', seat: 0 });
      expect(session.seat).toBe(0);
      expect(JSON.parse(store.get('truco.session')!)).toEqual({ code: 'BCDF', token: 'tok', name: 'Ana' });
      session.leave();
      expect(store.has('truco.session')).toBe(false);
      expect(socket.connected).toBe(false);
      expect(session.seat).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('roomState updates the seat and reaches onRoomState listeners', async () => {
    const { socket, session } = await connected();
    const states: unknown[] = [];
    session.onRoomState((s) => states.push(s));
    socket.fire('roomState', { code: 'BCDF', phase: 'lobby', creatorSeat: 0, seats: [], yourSeat: 2 });
    expect(session.seat).toBe(2);
    expect(states).toHaveLength(1);
  });

  it('rejoin, startMatch and rematch resolve with the server ack; a missing ack times out', async () => {
    vi.useFakeTimers();
    const { socket, session } = await connected();
    const r = session.rejoin('BCDF', 'tok');
    expect(socket.emitted.at(-1)!.args[0]).toEqual({ code: 'BCDF', token: 'tok' });
    socket.lastAck('rejoin')({ ok: true, seat: 3 });
    await expect(r).resolves.toEqual({ ok: true, seat: 3 });
    expect(session.seat).toBe(3);
    const s = session.startMatch();
    socket.lastAck('startMatch')({ ok: false, reason: 'só o criador pode iniciar' });
    await expect(s).resolves.toEqual({ ok: false, reason: 'só o criador pode iniciar' });
    const m = session.rematch();
    vi.advanceTimersByTime(5000);
    await expect(m).resolves.toMatchObject({ ok: false });
  });

  it('onDisconnect fires when the socket drops; listeners can unsubscribe', async () => {
    const { socket, session } = await connected();
    let drops = 0;
    const off = session.onDisconnect(() => drops++);
    socket.fire('disconnect', 'transport close');
    off();
    socket.fire('disconnect', 'transport close');
    expect(drops).toBe(1);
  });

  it('connect() rejects when the first connection fails', async () => {
    const socket = new FakeSocket();
    socket.connect = function (this: FakeSocket) {
      this.fire('connect_error', new Error('refused'));
      return this;
    };
    const session = new NetworkSession({ socketFactory: () => socket });
    await expect(session.connect()).rejects.toThrow();
  });
});
