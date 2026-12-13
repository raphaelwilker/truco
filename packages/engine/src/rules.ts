import type { HandResult, Play, Rank, Seat, TrickResult } from './types';
import { cardStrength } from './cards';
import { teamOf } from './hand';

/**
 * Winner seat of a trick. When the top strength is tied between partners the team wins
 * and the first-played of the tied cards takes it; a tie between opposing teams
 * (including 3+ tied cards across both teams) returns null.
 */
export function resolveTrick(plays: Play[], manilha: Rank): Seat | null {
  let best = -1;
  for (const p of plays) best = Math.max(best, cardStrength(p.card, manilha));
  const top = plays.filter((p) => cardStrength(p.card, manilha) === best);
  const first = top[0];
  if (first === undefined) return null;
  return top.every((p) => teamOf(p.seat) === teamOf(first.seat)) ? first.seat : null;
}

/** Hand outcome from trick results (cangar rules). */
export function decideHand(results: TrickResult[]): HandResult {
  const pending: HandResult = { status: 'pending' };
  const [a, b, c] = results;
  if (a === undefined || b === undefined) return pending;
  if (a === null) {
    if (b !== null) return { status: 'won', team: b };
    if (c === undefined) return pending;
    return c === null ? { status: 'draw' } : { status: 'won', team: c };
  }
  if (b === null || b === a) return { status: 'won', team: a };
  if (c === undefined) return pending;
  return { status: 'won', team: c === null ? a : c };
}
