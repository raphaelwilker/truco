import type { Action, Seat } from '@truco/engine';
import type { Ack } from '@truco/protocol';
import { actionToServer, eventToScreen, viewToScreen } from '../perspective';
import { MATCH_CLOSED, type GameTransport, type GameUpdate, type SendResult } from '../transport';
import { NOT_CONNECTED } from './connectionErrors';

/** How long an action (or any request) waits for the server's ack before giving up. */
export const ACK_TIMEOUT_MS = 5000;

/** What a transport needs from its `NetworkSession` (the session owns the socket). */
export interface TransportLink {
  readonly connected: boolean;
  /** Sends `action` (server seats) and resolves with the ack; never rejects. */
  sendAction(action: Action): Promise<Ack>;
  /** Makes `t` the receiver of server updates; returns the updates that arrived while nobody was attached. */
  attach(t: NetworkTransport): GameUpdate[];
  detach(t: NetworkTransport): void;
}

/**
 * Online match as a `GameTransport`: server updates are rotated to screen perspective (the player is always
 * screen seat 0) and actions rotated back. Updates that arrive before `start()` are held and flushed by it.
 * `stop()` only drops listeners; the connection belongs to the session.
 */
export class NetworkTransport implements GameTransport {
  private listeners: Array<(u: GameUpdate) => void> = [];
  private pending: GameUpdate[];
  private started = false;
  private stopped = false;
  /** Server seat of the viewer, from the latest server view. */
  private viewer: Seat | null = null;

  constructor(private readonly link: TransportLink) {
    this.pending = [...link.attach(this)];
    const last = this.pending[this.pending.length - 1];
    if (last) this.viewer = last.view.seat;
  }

  onUpdate(cb: (u: GameUpdate) => void): void {
    this.listeners.push(cb);
  }

  start(): void {
    if (this.stopped || this.started) return;
    this.started = true;
    const held = this.pending;
    this.pending = [];
    for (const u of held) this.deliver(u);
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    this.listeners = [];
    this.pending = [];
    this.link.detach(this);
  }

  /** Called by the session for each server `update` while this transport is attached. */
  receive(u: GameUpdate): void {
    if (this.stopped) return;
    this.viewer = u.view.seat;
    if (!this.started) this.pending.push(u);
    else this.deliver(u);
  }

  async send(action: Action): Promise<SendResult> {
    if (this.stopped) return { ok: false, reason: MATCH_CLOSED };
    if (this.viewer === null) return { ok: false, reason: 'a partida ainda não começou' };
    if (!this.link.connected) return { ok: false, reason: NOT_CONNECTED };
    let wire: Action;
    try {
      wire = actionToServer(action, this.viewer);
    } catch (e) {
      console.error('NetworkTransport: bad action', action, e);
      return { ok: false, reason: 'ação inválida' };
    }
    const ack = await this.link.sendAction(wire);
    return ack.ok ? { ok: true } : { ok: false, reason: ack.reason };
  }

  private deliver(raw: GameUpdate): void {
    let update: GameUpdate;
    try {
      const viewer = raw.view.seat;
      update = { view: viewToScreen(raw.view), events: raw.events.map((e) => eventToScreen(e, viewer)) };
    } catch (e) {
      console.error('NetworkTransport: could not read server update', e);
      return;
    }
    for (const cb of [...this.listeners]) {
      try {
        cb(update);
      } catch (e) {
        console.error('NetworkTransport listener failed', e);
      }
    }
  }
}
