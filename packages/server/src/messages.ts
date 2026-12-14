import type { FailureCode } from '@truco/protocol';

/** Every message the server shows to players (pt-BR), in one place so tests and code share the same text. */

// Room and lobby
export const DEFAULT_PLAYER_NAME = 'Jogador';
export const ROOM_FULL = 'A sala está cheia.';
export const ROOM_NOT_FOUND = 'Sala não encontrada.';
export const ROOM_GONE = 'Sala não encontrada. Ela pode ter sido encerrada.';
export const INVALID_SESSION = 'Sessão inválida para esta sala.';
export const ALREADY_IN_ROOM = 'Você já está em uma sala.';
export const NOT_IN_ROOM = 'Você não está em uma sala.';
export const ONLY_CREATOR_STARTS = 'Só quem criou a sala pode iniciar.';
export const ONLY_CREATOR_REMATCHES = 'Só quem criou a sala pode jogar de novo.';
export const SERVER_FULL = 'Servidor cheio. Tente de novo em alguns minutos.';

// Match
export const MATCH_ALREADY_STARTED = 'A partida já começou.';
export const MATCH_NOT_OVER = 'A partida ainda não terminou.';
export const MATCH_NOT_RUNNING = 'A partida não está em andamento.';
export const MATCH_OVER = 'A partida já terminou.';
export const INVALID_ACTION = 'Ação inválida.';
export const NOT_YOUR_SEAT = 'Ação de outro jogador.';
export const ILLEGAL_MOVE = 'Jogada não permitida agora.';

// Chat and signals
export const INVALID_TEXT = 'A mensagem precisa ter de 1 a 200 caracteres.';
export const CHAT_TOO_FAST = 'Calma: uma mensagem por segundo.';
export const INVALID_SIGNAL = 'Sinal inválido.';
export const SIGNAL_TOO_FAST = 'Aguarde um pouco para outro sinal.';
export const NO_HAND_IN_PROGRESS = 'Não há mão em andamento.';

// Input and limits
export const INVALID_MESSAGE = 'Mensagem inválida.';
export const FIELD_NAME = 'Nome';
export const FIELD_CODE = 'Código';
export const FIELD_SESSION = 'Sessão';
export const FIELD_TEXT = 'Texto';
export const invalidField = (label: string): string => `${label} inválido.`;
export const fieldTooLong = (label: string): string => `${label} grande demais.`;
export const TOO_MANY_MESSAGES = 'Muitas mensagens por segundo. Aguarde um pouco.';
export const TOO_MANY_CONNECTIONS = 'Muitas conexões deste endereço.';
export const TOO_MANY_ATTEMPTS = 'muitas tentativas, aguarde um minuto';
export const INTERNAL_ERROR = 'Erro interno do servidor.';

/** The message behind each specific failure code; the `Record` type makes a new FailureCode fail to compile here. */
export const FAILURE_MESSAGES: Record<Exclude<FailureCode, 'OTHER'>, string> = {
  INVALID_SESSION,
  ROOM_GONE,
  ROOM_NOT_FOUND,
  ROOM_FULL,
  MATCH_ALREADY_STARTED,
  TOO_MANY_ATTEMPTS,
  TOO_MANY_MESSAGES,
  SERVER_FULL,
  INTERNAL_ERROR,
  CHAT_TOO_FAST,
  INVALID_TEXT,
  SIGNAL_TOO_FAST,
  INVALID_SIGNAL,
  NO_HAND_IN_PROGRESS,
};

const CODES = new Map<string, FailureCode>(
  Object.entries(FAILURE_MESSAGES).map(([code, message]) => [message, code as FailureCode]),
);

/** The stable code sent with a failure message ('OTHER' for the rest). */
export function failureCode(reason: string): FailureCode {
  return CODES.get(reason) ?? 'OTHER';
}
