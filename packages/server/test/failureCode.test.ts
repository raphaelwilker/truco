import { describe, expect, it } from 'vitest';
import { INTERNAL_ERROR, INVALID_SESSION, MATCH_NOT_OVER, ROOM_GONE, TOO_MANY_ATTEMPTS, TOO_MANY_MESSAGES, failureCode } from '../src/messages';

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
});
