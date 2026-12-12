import { describe, expect, it } from 'vitest';
import type { Action, Card, PlayerView } from '@truco/engine';
import { betDialogModel, elevenDialogModel } from '../src/dialogModel';

const c = (rank: Card['rank'], suit: Card['suit']): Card => ({ rank, suit });
const respond = (response: 'accept' | 'raise' | 'run', seat: 0 | 2 = 0): Action => ({ type: 'respondBet', seat, response });

function view(over: Partial<PlayerView>): PlayerView {
  return {
    seat: 0, phase: 'inHand', scores: [0, 0], special: 'none', vira: c('3', 'hearts'), manilha: 'Q', turn: 1,
    hands: [[c('Q', 'spades')], null, null, null], handSizes: [1, 3, 3, 3], table: [], trickResults: [],
    stake: 1, pendingBet: null, legal: [], winner: null, folded: [false, false, false, false], ...over,
  };
}

describe('betDialogModel', () => {
  const pending = { requester: 1 as const, toTeam: 0 as const, proposed: 3 as const };
  it('is null without respondBet actions', () => {
    expect(betDialogModel(view({ pendingBet: pending }))).toBeNull();
    expect(betDialogModel(view({ legal: [{ type: 'requestBet', seat: 0 }] }))).toBeNull();
  });
  it('maps legal respondBet actions to Aceitar/Aumentar/Correr with the proposed stake in the text', () => {
    const legal = [respond('accept'), respond('raise'), respond('run')];
    const m = betDialogModel(view({ pendingBet: pending, legal }))!;
    expect(m.text).toBe('TRUCO! Aceita?');
    expect(m.options.map((o) => o.label)).toEqual(['Aceitar', 'Aumentar', 'Correr']);
    expect(m.options.map((o) => o.action)).toEqual(legal);
  });
  it('omits Aumentar when no raise is legal (stake 12)', () => {
    const m = betDialogModel(view({ pendingBet: { ...pending, proposed: 12 }, legal: [respond('accept'), respond('run')] }))!;
    expect(m.text).toBe('DOZE! Aceita?');
    expect(m.options.map((o) => o.kind)).toEqual(['accept', 'run']);
  });
  it('ignores responses of another seat', () => {
    expect(betDialogModel(view({ pendingBet: pending, legal: [respond('accept', 2)] }))).toBeNull();
  });
});

describe('elevenDialogModel', () => {
  const legal: Action[] = [{ type: 'decideEleven', seat: 0, play: true }, { type: 'decideEleven', seat: 0, play: false }];
  it('is null when no decision is legal', () => {
    expect(elevenDialogModel(view({}))).toBeNull();
  });
  it("offers Jogar/Correr and exposes the partner's cards", () => {
    const partner = [c('3', 'clubs'), c('A', 'hearts'), c('K', 'spades')];
    const m = elevenDialogModel(view({ phase: 'elevenDecision', legal, hands: [[c('Q', 'spades')], null, partner, null] }))!;
    expect(m.options.map((o) => [o.label, o.action])).toEqual([['Jogar', legal[0]], ['Correr', legal[1]]]);
    expect(m.partnerCards).toEqual(partner);
  });
  it('carries the vira and manilha so the decision can be made with them in sight', () => {
    const m = elevenDialogModel(view({ phase: 'elevenDecision', legal, vira: c('3', 'hearts'), manilha: 'Q' }))!;
    expect(m.vira).toEqual(c('3', 'hearts'));
    expect(m.manilha).toBe('Q');
  });
});
