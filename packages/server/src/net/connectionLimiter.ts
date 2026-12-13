import type { Socket } from 'socket.io';
import { describeError } from '../game/scheduler';
import { INTERNAL_ERROR, TOO_MANY_CONNECTIONS } from '../messages';

export const MAX_CONNECTIONS_PER_IP = 20;
/** Address used when the handshake carries none. */
export const UNKNOWN_IP = 'unknown';

/** Caps open sockets per client address and remembers each socket's address. */
export class ConnectionLimiter {
  private readonly openPerIp = new Map<string, number>();
  private readonly ipBySocket = new Map<string, string>();

  constructor(private readonly opts: { trustProxy: boolean; maxPerIp?: number }) {}

  /** Client address: the first `x-forwarded-for` entry when the proxy is trusted, else the TCP peer. */
  clientIp(socket: Socket): string {
    if (this.opts.trustProxy) {
      const header = socket.handshake.headers['x-forwarded-for'];
      const value = Array.isArray(header) ? header[0] : header;
      const first = value?.split(',')[0]?.trim();
      if (first) return first;
    }
    return socket.handshake.address || UNKNOWN_IP;
  }

  /** Address recorded for an admitted socket. */
  ipOf(socketId: string): string {
    return this.ipBySocket.get(socketId) ?? UNKNOWN_IP;
  }

  /** socket.io middleware: refuses the connection once its address already holds the maximum. */
  admit(socket: Socket, next: (err?: Error) => void): void {
    try {
      const ip = this.clientIp(socket);
      const open = this.openPerIp.get(ip) ?? 0;
      if (open >= (this.opts.maxPerIp ?? MAX_CONNECTIONS_PER_IP)) {
        next(new Error(TOO_MANY_CONNECTIONS));
        return;
      }
      this.openPerIp.set(ip, open + 1);
      this.ipBySocket.set(socket.id, ip);
      let released = false;
      // The transport closing covers both a normal disconnect and a socket that never finished connecting.
      socket.conn.once('close', () => {
        if (released) return;
        released = true;
        this.release(ip, socket.id);
      });
      next();
    } catch (e) {
      console.error('ConnectionLimiter: admit failed:', describeError(e));
      next(new Error(INTERNAL_ERROR));
    }
  }

  private release(ip: string, socketId: string): void {
    const n = (this.openPerIp.get(ip) ?? 1) - 1;
    if (n <= 0) this.openPerIp.delete(ip);
    else this.openPerIp.set(ip, n);
    this.ipBySocket.delete(socketId);
  }
}
