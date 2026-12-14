import { describe, expect, it } from 'vitest';
import { TurnDeadline } from '../src/game/turnDeadline';

const LIMIT = 30_000;

describe('TurnDeadline', () => {
  it('o prazo de uma versao comeca na primeira consulta e so diminui', () => {
    const deadline = new TurnDeadline(LIMIT);
    expect(deadline.remainingMs(1, 1000)).toBe(LIMIT);
    expect(deadline.remainingMs(1, 21_000)).toBe(LIMIT - 20_000);
    expect(deadline.remainingMs(1, 1000 + LIMIT + 5)).toBe(0);
  });

  it('nova versao ganha prazo cheio', () => {
    const deadline = new TurnDeadline(LIMIT);
    deadline.remainingMs(1, 0);
    expect(deadline.remainingMs(2, 10_000)).toBe(LIMIT);
  });

  it('restart da prazo cheio na mesma versao', () => {
    const deadline = new TurnDeadline(LIMIT);
    deadline.remainingMs(1, 0);
    deadline.restart();
    expect(deadline.remainingMs(1, 10_000)).toBe(LIMIT);
  });

  it('0 desliga', () => {
    expect(new TurnDeadline(0).enabled).toBe(false);
    expect(new TurnDeadline(LIMIT).enabled).toBe(true);
  });
});
