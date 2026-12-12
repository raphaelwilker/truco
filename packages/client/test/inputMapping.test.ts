import { describe, expect, it } from 'vitest';
import type { Action, Card, PlayerView } from '@truco/engine';
import { clickableSlots, legalActionForSlot, runAction, trucoAction } from '../src/inputMapping';
import { tablePlayAngle } from '../src/layout';

const c = (rank: Card['rank'], suit: Card['suit']): Card => ({ rank, suit });

function view(over: Partial<PlayerView>): PlayerView {
  return {
    seat: 0, phase: 'inHand', scores: [0, 0], special: 'none', vira: c('3', 'hearts'), manilha: 'Q', turn: 0,
    hands: [[c('Q', 'spades'), c('J', 'spades'), c('J', 'diamonds')], null, null, null],
    handSizes: [3, 3, 3, 3], table: [], trickResults: [], stake: 1, pendingBet: null, legal: [], winner: null,
    ...over,
  };
}

describe('inputMapping', () => {
  const legal: Action[] = [
    { type: 'play', seat: 0, card: c('Q', 'spades') },
    { type: 'play', seat: 0, card: c('J', 'diamonds') },
    { type: 'requestBet', seat: 0 },
  ];

  it('maps slots to the legal play action for that card, or null', () => {
    const v = view({ legal });
    expect(legalActionForSlot(v, 0)).toBe(legal[0]);
    expect(legalActionForSlot(v, 1)).toBeNull();
    expect(legalActionForSlot(v, 2)).toBe(legal[1]);
    expect(legalActionForSlot(v, 7)).toBeNull();
    expect(clickableSlots(v)).toEqual([true, false, true]);
  });

  it('is not clickable when it is not our turn (no legal plays)', () => {
    expect(clickableSlots(view({ legal: [] }))).toEqual([false, false, false]);
  });

  it('iron hands use playBlind by slot', () => {
    const blind: Action[] = [0, 1, 2].map((slot) => ({ type: 'playBlind', seat: 0, slot }));
    const v = view({ special: 'iron', hands: [null, null, null, null], legal: blind });
    expect(legalActionForSlot(v, 1)).toBe(blind[1]);
    expect(clickableSlots(v)).toEqual([true, true, true]);
  });

  it('finds truco and run actions in legal', () => {
    expect(trucoAction(view({ legal }))).toBe(legal[2]);
    expect(runAction(view({ legal }))).toBeNull();
    const run: Action = { type: 'respondBet', seat: 0, response: 'run' };
    expect(runAction(view({ legal: [run, { type: 'respondBet', seat: 0, response: 'accept' }] }))).toBe(run);
  });

  it('table cards have a pose per seat', () => {
    expect([0, 1, 2, 3].map((s) => typeof tablePlayAngle(s as 0 | 1 | 2 | 3))).toEqual(['number', 'number', 'number', 'number']);
  });
});
