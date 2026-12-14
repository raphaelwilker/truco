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
  /** How long a connected human has to act before the bot acts for them (0 = no limit). */
  turnTimeoutMs?: number;
  /** Gap between a bot partner's manilha signals (0 = bots never signal). */
  botSignalSpacingMs?: number;
}

const MAX_DELAY_MS = 60_000;
const MAX_PROXY_HOPS = 10;
/** A shorter (non-zero) time limit would have the bot play for humans before they can react. */
const MIN_TURN_TIMEOUT_MS = 1000;

/** An integer accepted by `valid`; `fallback` when unset or blank; anything else throws naming the variable. */
function readInt<F>(
  name: string,
  raw: string | undefined,
  valid: (n: number) => boolean,
  fallback: F,
  hint = '',
): number | F {
  if (raw === undefined || raw.trim() === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || !valid(n)) throw new Error(`${name} inválido: ${raw}${hint}`);
  return n;
}

/** An integer from 0 to `max`; `fallback` when unset or blank; anything else throws naming the variable. */
function readBoundedInt<F>(name: string, raw: string | undefined, max: number, fallback: F): number | F {
  return readInt(name, raw, (n) => n >= 0 && n <= max, fallback);
}

/** `TURN_TIMEOUT_MS`: 0 (off) or from MIN_TURN_TIMEOUT_MS to MAX_DELAY_MS; `undefined` when unset. */
function readTurnTimeout(raw: string | undefined): number | undefined {
  const valid = (ms: number) => ms === 0 || (ms >= MIN_TURN_TIMEOUT_MS && ms <= MAX_DELAY_MS);
  const hint = ` (use 0 para desligar ou de ${MIN_TURN_TIMEOUT_MS} a ${MAX_DELAY_MS})`;
  return readInt('TURN_TIMEOUT_MS', raw, valid, undefined, hint);
}

/** Sets an optional key only when given, so unset ones keep the server defaults. */
function setIfGiven<K extends keyof ServerEnvConfig>(config: ServerEnvConfig, key: K, value: ServerEnvConfig[K]): void {
  if (value !== undefined) config[key] = value;
}

function readPort(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === '') return DEFAULT_PORT;
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 0 || port > MAX_PORT) throw new Error(`PORT inválida: ${raw}`);
  return port;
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
 * Server settings from the environment: `PORT`, `CORS_ORIGIN`, `TRUST_PROXY_HOPS`, `LOG_CLIENT_IP`, `NODE_ENV`, and
 * the optional pace `BOT_DELAY_MS`, `NEXT_HAND_DELAY_MS`, `PARTNER_WAIT_MS`, `TURN_TIMEOUT_MS`,
 * `BOT_SIGNAL_SPACING_MS`.
 */
export function readConfig(env: Record<string, string | undefined>): ServerEnvConfig {
  const config: ServerEnvConfig = {
    port: readPort(env.PORT),
    corsOrigin: readOrigins(env.CORS_ORIGIN, env.NODE_ENV),
    trustProxyHops: readBoundedInt('TRUST_PROXY_HOPS', env.TRUST_PROXY_HOPS, MAX_PROXY_HOPS, 0),
  };
  if (env.LOG_CLIENT_IP === '1') config.logClientIp = true;
  setIfGiven(config, 'botDelayMs', readBoundedInt('BOT_DELAY_MS', env.BOT_DELAY_MS, MAX_DELAY_MS, undefined));
  const nextHandDelayMs = readBoundedInt('NEXT_HAND_DELAY_MS', env.NEXT_HAND_DELAY_MS, MAX_DELAY_MS, undefined);
  setIfGiven(config, 'nextHandDelayMs', nextHandDelayMs);
  setIfGiven(config, 'partnerWaitMs', readBoundedInt('PARTNER_WAIT_MS', env.PARTNER_WAIT_MS, MAX_DELAY_MS, undefined));
  setIfGiven(config, 'turnTimeoutMs', readTurnTimeout(env.TURN_TIMEOUT_MS));
  const botSignalSpacingMs = readBoundedInt('BOT_SIGNAL_SPACING_MS', env.BOT_SIGNAL_SPACING_MS, MAX_DELAY_MS, undefined);
  setIfGiven(config, 'botSignalSpacingMs', botSignalSpacingMs);
  return config;
}
