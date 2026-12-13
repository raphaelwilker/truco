/** Failures made on the client side (no server answer behind them), shared by the session and its transport. */
export const LOST_CONNECTION = 'conexão com o servidor perdida';
export const NO_ANSWER = 'o servidor não respondeu';
export const NOT_CONNECTED = 'sem conexão com o servidor';

/** A request failed for lack of a connection or an answer (not because the server refused it). */
export function isConnectionFailure(reason: string): boolean {
  return reason === LOST_CONNECTION || reason === NO_ANSWER || reason === NOT_CONNECTED;
}
