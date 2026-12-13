const DEFAULT_PORT = 3001;
const MAX_PORT = 65535;
const PAGES_ORIGIN = 'https://raphaelwilker.github.io';
const DEV_ORIGIN = 'http://localhost:5173';

export interface ServerEnvConfig {
  port: number;
  corsOrigin: string[];
  /** Read the client address from `x-forwarded-for` (needed behind Render's proxy). */
  trustProxy: boolean;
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

function readOrigins(raw: string | undefined, nodeEnv: string | undefined): string[] {
  const fallback = nodeEnv === 'production' ? [PAGES_ORIGIN] : [PAGES_ORIGIN, DEV_ORIGIN];
  const origins = (raw ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter((o) => o !== '');
  return origins.length > 0 ? origins : fallback;
}

/**
 * Server settings from the environment: `PORT`, `CORS_ORIGIN`, `TRUST_PROXY`, `NODE_ENV`, and the optional
 * pace `BOT_DELAY_MS`, `NEXT_HAND_DELAY_MS`, `PARTNER_WAIT_MS`.
 */
export function readConfig(env: Record<string, string | undefined>): ServerEnvConfig {
  const config: ServerEnvConfig = {
    port: readPort(env.PORT),
    corsOrigin: readOrigins(env.CORS_ORIGIN, env.NODE_ENV),
    trustProxy: env.TRUST_PROXY !== 'false',
  };
  const pace = {
    botDelayMs: readDelay('BOT_DELAY_MS', env.BOT_DELAY_MS),
    nextHandDelayMs: readDelay('NEXT_HAND_DELAY_MS', env.NEXT_HAND_DELAY_MS),
    partnerWaitMs: readDelay('PARTNER_WAIT_MS', env.PARTNER_WAIT_MS),
  };
  for (const [k, v] of Object.entries(pace)) if (v !== undefined) Object.assign(config, { [k]: v });
  return config;
}
