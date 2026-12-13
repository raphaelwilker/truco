import type { Socket } from 'socket.io';
import { describeError } from '../game/scheduler';
import { INTERNAL_ERROR, TOO_MANY_CONNECTIONS } from '../messages';

export const MAX_CONNECTIONS_PER_IP = 20;
/** Address used when the handshake carries none. */
export const UNKNOWN_IP = 'unknown';

/**
 * Client address seen through `hops` trusted reverse proxies. Each proxy appends the address it received from,
 * so only the last `hops` entries of `x-forwarded-for` are trustworthy and anything to their left may be forged.
 * `hops` 0 (or a list shorter than `hops`) falls back to the TCP peer: at worst too strict, never forgeable.
 */
export function clientIpFrom(forwardedFor: string | string[] | undefined, address: string, hops: number): string {
  const peer = address || UNKNOWN_IP;
  if (hops <= 0 || forwardedFor === undefined) return peer;
  const lines = Array.isArray(forwardedFor) ? forwardedFor : [forwardedFor];
  const list = lines
    .join(',')
    .split(',')
    .map((x) => x.trim())
    .filter((x) => x !== '');
  if (list.length < hops) return peer;
  return list[list.length - hops] ?? peer;
}

/** Caps open sockets per client address and remembers each socket's address. */
export class ConnectionLimiter {
  private readonly openPerIp = new Map<string, number>();
  private readonly ipBySocket = new Map<string, string>();

  constructor(private readonly opts: { trustProxyHops: number; maxPerIp?: number; logClientIp?: boolean }) {}

  /** Client address (see `clientIpFrom`). */
  clientIp(socket: Socket): string {
    return clientIpFrom(socket.handshake.headers['x-forwarded-for'], socket.handshake.address, this.opts.trustProxyHops);
  }

  /** Address recorded for an admitted socket. */
  ipOf(socketId: string): string {
    return this.ipBySocket.get(socketId) ?? UNKNOWN_IP;
  }

  /** socket.io middleware: refuses the connection once its address already holds the maximum. */
  admit(socket: Socket, next: (err?: Error) => void): void {
    try {
      const ip = this.clientIp(socket);
      if (this.opts.logClientIp) logAddress(socket, ip);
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

/** `LOG_CLIENT_IP`: the chosen address next to the raw header and TCP peer, to confirm TRUST_PROXY_HOPS after a deploy. */
function logAddress(socket: Socket, ip: string): void {
  const xff = socket.handshake.headers['x-forwarded-for'];
  console.log(`conexão: ip=${ip} x-forwarded-for=${JSON.stringify(xff ?? null)} peer=${socket.handshake.address}`);
}
