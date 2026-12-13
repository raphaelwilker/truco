import type { SessionSocket } from '../src/network/NetworkSession';

type Handler = (...args: unknown[]) => void;

/** Minimal stand-in for a socket.io client socket: records emits, lets the test fire server events. */
export class FakeSocket implements SessionSocket {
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
  /** The connection is lost without the client asking (socket.io will try to reconnect). */
  drop(reason = 'transport close'): void {
    this.connected = false;
    this.fire('disconnect', reason);
  }
  /** socket.io's automatic reconnection succeeded. */
  reconnect(): void {
    this.connected = true;
    this.fire('connect');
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
