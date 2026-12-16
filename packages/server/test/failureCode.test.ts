import type { FailureCode } from '@truco/protocol';
import { describe, expect, it } from 'vitest';
import { FAILURE_MESSAGES, INTERNAL_ERROR, INVALID_SESSION, MATCH_NOT_OVER, ROOM_GONE, TOO_MANY_ATTEMPTS, TOO_MANY_MESSAGES, failureCode } from '../src/messages';

describe('failureCode', () => {
  it('codigos estaveis para as falhas que o cliente distingue', () => {
    expect(failureCode(INVALID_SESSION)).toBe('INVALID_SESSION');
    expect(failureCode(ROOM_GONE)).toBe('ROOM_GONE');
    expect(failureCode(TOO_MANY_ATTEMPTS)).toBe('TOO_MANY_ATTEMPTS');
    expect(failureCode(TOO_MANY_MESSAGES)).toBe('TOO_MANY_MESSAGES');
    expect(failureCode(INTERNAL_ERROR)).toBe('INTERNAL_ERROR');
  });
  it('o resto e OTHER', () => {
    expect(failureCode(MATCH_NOT_OVER)).toBe('OTHER');
    expect(failureCode('qualquer coisa')).toBe('OTHER');
  });
  it('todo FailureCode exceto OTHER tem mensagem propria e volta ao mesmo codigo', () => {
    const all: Array<Exclude<FailureCode, 'OTHER'>> = [
      'INVALID_SESSION',
      'ROOM_GONE',
      'ROOM_NOT_FOUND',
      'ROOM_FULL',
      'MATCH_ALREADY_STARTED',
      'TOO_MANY_ATTEMPTS',
      'TOO_MANY_MESSAGES',
      'SERVER_FULL',
      'INTERNAL_ERROR',
      'CHAT_TOO_FAST',
      'INVALID_TEXT',
      'SIGNAL_TOO_FAST',
      'INVALID_SIGNAL',
      'NO_HAND_IN_PROGRESS',
    ];
    expect(Object.keys(FAILURE_MESSAGES).sort()).toEqual([...all].sort());
    expect(new Set(Object.values(FAILURE_MESSAGES)).size).toBe(all.length);
    for (const code of all) expect(failureCode(FAILURE_MESSAGES[code])).toBe(code);
  });
});
