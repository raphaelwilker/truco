import { describe, expect, it } from 'vitest';
import type { Action, Card, PlayerView } from '@truco/engine';
import { clickableSlots, correrAction, foldAction, legalActionForSlot, pressCorrer, runAction, trucoAction } from '../src/inputMapping';
import { tablePlayAngle } from '../src/layout';

const c = (rank: Card['rank'], suit: Card['suit']): Card => ({ rank, suit });

function view(over: Partial<PlayerView>): PlayerView {
  return {
    seat: 0, phase: 'inHand', scores: [0, 0], special: 'none', vira: c('3', 'hearts'), manilha: 'Q', turn: 0,
    hands: [[c('Q', 'spades'), c('J', 'spades'), c('J', 'diamonds')], null, null, null],
    handSizes: [3, 3, 3, 3], table: [], trickResults: [], stake: 1, pendingBet: null, legal: [], winner: null, folded: [false, false, false, false],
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

  it('the CORRER button maps to the bet run response when one is asked, else to fold, else nothing', () => {
    const fold: Action = { type: 'fold', seat: 0 };
    const run: Action = { type: 'respondBet', seat: 0, response: 'run' };
    expect(foldAction(view({ legal: [fold] }))).toBe(fold);
    expect(correrAction(view({ legal: [fold] }))).toBe(fold);
    expect(correrAction(view({ legal: [run, { type: 'respondBet', seat: 0, response: 'accept' }] }))).toBe(run);
    expect(correrAction(view({ legal: [] }))).toBeNull();
    expect(correrAction(view({ legal: [{ type: 'fold', seat: 2 }] }))).toBeNull();
  });

  it('table cards have a pose per seat', () => {
    expect([0, 1, 2, 3].map((s) => typeof tablePlayAngle(s as 0 | 1 | 2 | 3))).toEqual(['number', 'number', 'number', 'number']);
  });
});

describe('pressCorrer', () => {
  const fold: Action = { type: 'fold', seat: 0 };
  const run: Action = { type: 'respondBet', seat: 0, response: 'run' };
  const accept: Action = { type: 'respondBet', seat: 0, response: 'accept' };

  it('the first press on a fold only arms the confirmation, the second sends the fold', () => {
    const v = view({ legal: [fold] });
    expect(pressCorrer(v, false)).toEqual({ send: null, armed: true });
    expect(pressCorrer(v, true)).toEqual({ send: fold, armed: false });
  });

  it('declining a pending bet is a single press, armed or not', () => {
    const v = view({ legal: [accept, run] });
    expect(pressCorrer(v, false)).toEqual({ send: run, armed: false });
    expect(pressCorrer(v, true)).toEqual({ send: run, armed: false });
  });

  it('does nothing when neither is legal, and clears a stale armed flag', () => {
    expect(pressCorrer(view({ legal: [] }), true)).toEqual({ send: null, armed: false });
  });
});
