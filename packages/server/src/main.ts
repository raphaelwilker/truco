import { readConfig } from './config';
import { createGameServer } from './net/createServer';

const config = readConfig(process.env);
const server = createGameServer(config);
console.log(`Truco server na porta ${server.port} (CORS: ${config.corsOrigin.join(', ')})`);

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
