import { createGameServer } from './net/createServer';

const DEFAULT_PORT = 3001;
const DEFAULT_CORS_ORIGIN = 'https://raphaelwilker.github.io,http://localhost:5173';

function readPort(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === '') return DEFAULT_PORT;
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`PORT inválida: ${raw}`);
  return port;
}

function readOrigins(raw: string | undefined): string[] {
  const origins = (raw ?? DEFAULT_CORS_ORIGIN)
    .split(',')
    .map((o) => o.trim())
    .filter((o) => o !== '');
  return origins.length > 0 ? origins : DEFAULT_CORS_ORIGIN.split(',');
}

const corsOrigin = readOrigins(process.env.CORS_ORIGIN);
const server = createGameServer({ port: readPort(process.env.PORT), corsOrigin });
console.log(`Truco server na porta ${server.port} (CORS: ${corsOrigin.join(', ')})`);

let closing = false;
const shutdown = () => {
  if (closing) return;
  closing = true;
  server.close().then(
    () => process.exit(0),
    () => process.exit(1),
  );
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
