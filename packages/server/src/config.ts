const DEFAULT_PORT = 3001;
const MAX_PORT = 65535;
const PAGES_ORIGIN = 'https://raphaelwilker.github.io';
const DEV_ORIGIN = 'http://localhost:5173';

export interface ServerEnvConfig {
  port: number;
  corsOrigin: string[];
  /** Reverse proxies in front of the server whose `x-forwarded-for` entries are trusted (0 = TCP peer). */
  trustProxyHops: number;
  /** `LOG_CLIENT_IP=1`: log each connection's address (temporary, to confirm TRUST_PROXY_HOPS). */
  logClientIp?: boolean;
  /** Optional match pace (ms), e.g. a short pace for browser checks; unset keeps the server defaults. */
  botDelayMs?: number;
  nextHandDelayMs?: number;
  partnerWaitMs?: number;
}

const MAX_DELAY_MS = 60_000;

function readDelay(name: string, raw: string | undefined): number | undefined {
  if (raw === undefined || raw.trim() === '') return undefined;
  const ms = Number(raw);
  if (!Number.isInteger(ms) || ms < 0 || ms > MAX_DELAY_MS) throw new Error(`${name} inválido: ${raw}`);
  return ms;
}

function readPort(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === '') return DEFAULT_PORT;
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 0 || port > MAX_PORT) throw new Error(`PORT inválida: ${raw}`);
  return port;
}

const MAX_PROXY_HOPS = 10;

function readHops(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === '') return 0;
  const hops = Number(raw);
  if (!Number.isInteger(hops) || hops < 0 || hops > MAX_PROXY_HOPS) throw new Error(`TRUST_PROXY_HOPS inválido: ${raw}`);
  return hops;
}

function readOrigins(raw: string | undefined, nodeEnv: string | undefined): string[] {
  const fallback = nodeEnv === 'production' ? [PAGES_ORIGIN] : [PAGES_ORIGIN, DEV_ORIGIN];
  const origins = (raw ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter((o) => o !== '');
  return origins.length > 0 ? origins : fallback;
}

/**
 * Server settings from the environment: `PORT`, `CORS_ORIGIN`, `TRUST_PROXY_HOPS`, `LOG_CLIENT_IP`, `NODE_ENV`, and the optional
 * pace `BOT_DELAY_MS`, `NEXT_HAND_DELAY_MS`, `PARTNER_WAIT_MS`.
 */
export function readConfig(env: Record<string, string | undefined>): ServerEnvConfig {
  const config: ServerEnvConfig = {
    port: readPort(env.PORT),
    corsOrigin: readOrigins(env.CORS_ORIGIN, env.NODE_ENV),
    trustProxyHops: readHops(env.TRUST_PROXY_HOPS),
  };
  const pace = {
    botDelayMs: readDelay('BOT_DELAY_MS', env.BOT_DELAY_MS),
    nextHandDelayMs: readDelay('NEXT_HAND_DELAY_MS', env.NEXT_HAND_DELAY_MS),
    partnerWaitMs: readDelay('PARTNER_WAIT_MS', env.PARTNER_WAIT_MS),
  };
  if (env.LOG_CLIENT_IP === '1') config.logClientIp = true;
  for (const [k, v] of Object.entries(pace)) if (v !== undefined) Object.assign(config, { [k]: v });
  return config;
}
