import { describe, expect, it } from 'vitest';
import type { Seat, Suit } from '@truco/engine';
import { BotSignals } from '../src/game/BotSignals';
import { FakeScheduler } from './fakeScheduler';

const SPACING = 1200;

type Sent = { to: Seat; from: Seat; suit: Suit; at: number };

function setup(opts: { suits?: Partial<Record<Seat, Suit[]>>; spacingMs?: number } = {}) {
  const scheduler = new FakeScheduler();
  let suits: Partial<Record<Seat, Suit[]>> = opts.suits ?? {};
  const valid = new Set<Seat>([0, 1, 2, 3]);
  const sent: Sent[] = [];
  const signals = new BotSignals({
    scheduler,
    spacingMs: opts.spacingMs ?? SPACING,
    suitsOf: (from) => suits[from] ?? [],
    stillValid: (from) => valid.has(from),
    send: (to, from, suit) => sent.push({ to, from, suit, at: scheduler.now() }),
  });
  const setSuits = (s: Partial<Record<Seat, Suit[]>>) => (suits = s);
  return { scheduler, signals, sent, valid, setSuits };
}

describe('BotSignals', () => {
  it('envia cada naipe ao parceiro, em ordem, espacados de spacingMs', () => {
    const { scheduler, signals, sent } = setup({ suits: { 1: ['spades', 'clubs'], 2: ['hearts'] } });
    signals.startHand();
    expect(sent).toEqual([]);
    scheduler.advance(10 * SPACING);
    expect(sent).toEqual([
      { to: 3, from: 1, suit: 'spades', at: SPACING },
      { to: 0, from: 2, suit: 'hearts', at: SPACING },
      { to: 3, from: 1, suit: 'clubs', at: 2 * SPACING },
    ]);
  });

  it('cancel descarta o que estava pendente', () => {
    const { scheduler, signals, sent } = setup({ suits: { 2: ['diamonds', 'clubs'] } });
    signals.startHand();
    scheduler.advance(SPACING);
    signals.cancel();
    scheduler.advance(10 * SPACING);
    expect(sent.map((s) => s.suit)).toEqual(['diamonds']);
    expect(scheduler.pending).toBe(0);
  });

  it('novo startHand descarta os sinais da mao anterior', () => {
    const { scheduler, signals, sent, setSuits } = setup({ suits: { 0: ['clubs'] } });
    signals.startHand();
    setSuits({ 0: ['hearts'] });
    scheduler.advance(SPACING - 1);
    signals.startHand();
    scheduler.advance(10 * SPACING);
    expect(sent.map((s) => s.suit)).toEqual(['hearts']);
  });

  it('stillValid falso na hora do envio suprime so aquele envio', () => {
    const { scheduler, signals, sent, valid } = setup({ suits: { 2: ['spades', 'hearts', 'clubs'] } });
    signals.startHand();
    scheduler.advance(SPACING);
    valid.delete(2);
    scheduler.advance(SPACING);
    valid.add(2);
    scheduler.advance(SPACING);
    expect(sent.map((s) => s.suit)).toEqual(['spades', 'clubs']);
  });

  it('spacingMs 0 desliga: nada agendado', () => {
    const { scheduler, signals, sent } = setup({ suits: { 2: ['clubs'] }, spacingMs: 0 });
    signals.startHand();
    expect(scheduler.pending).toBe(0);
    scheduler.advance(10 * SPACING);
    expect(sent).toEqual([]);
  });
});
