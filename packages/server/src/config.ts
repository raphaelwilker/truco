const DEFAULT_PORT = 3001;
const MAX_PORT = 65535;
const PAGES_ORIGIN = 'https://raphaelwilker.github.io';
const DEV_ORIGIN = 'http://localhost:5173';

export interface ServerEnvConfig {
  port: number;
  corsOrigin: string[];
  /** Read the client address from `x-forwarded-for` (needed behind Render's proxy). */
  trustProxy: boolean;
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

/** Server settings from the environment: `PORT`, `CORS_ORIGIN`, `TRUST_PROXY`, `NODE_ENV`. */
export function readConfig(env: Record<string, string | undefined>): ServerEnvConfig {
  return {
    port: readPort(env.PORT),
    corsOrigin: readOrigins(env.CORS_ORIGIN, env.NODE_ENV),
    trustProxy: env.TRUST_PROXY !== 'false',
  };
}
