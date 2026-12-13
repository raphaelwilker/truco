import type { Action, Card, PlayerView, Rank, Seat } from './types';
import type { Rng } from './rng';
import { cardStrength, MANILHA_BASE, partnerOf, RANK_ORDER, TOP_STRENGTH } from './cards';
import { teamOf } from './hand';

/**
 * Thresholds on the sum of card strengths, expressed per rank so they follow RANK_ORDER.length.
 * Accepting a bet needs a 3-card hand summing to 1.4 per rank (about 2.8 per card, just above the mid-ladder),
 * so the bot folds clearly weak hands but still defends middling ones.
 */
const ACCEPT_FACTOR = 1.4;
/** "Mão de onze" sums two hands (6 cards): 3 per rank is about the mid-ladder per card, so the bot plays only when the pair is above average. */
const ELEVEN_FACTOR = 3;
const ACCEPT_TOTAL = RANK_ORDER.length * ACCEPT_FACTOR;
const ELEVEN_TOTAL = RANK_ORDER.length * ELEVEN_FACTOR;
const DEFAULT_MANILHA = RANK_ORDER[0] as Rank;

function strengths(cards: Card[], manilha: PlayerView['manilha']): number[] {
  return cards.map((card) => cardStrength(card, manilha ?? DEFAULT_MANILHA));
}

/** How many of `values` reach the top (3 or manilha) strength. */
const countTops = (values: number[]): number => values.filter((v) => v >= TOP_STRENGTH).length;

const pick = <T>(items: T[], rng: Rng): T => items[Math.floor(rng() * items.length)] as T;

/** Chooses an action from `view.legal`, or null when the seat has nothing to do. */
export function chooseAction(view: PlayerView, rng: Rng): Action | null {
  const { legal, seat } = view;
  if (legal.length === 0 || view.phase === 'handOver' || view.phase === 'matchOver') return null;
  const mine = view.hands[seat] ?? [];
  const find = <T extends Action['type']>(type: T) =>
    legal.filter((a): a is Extract<Action, { type: T }> => a.type === type);

  if (view.phase === 'elevenDecision') {
    const partner = view.hands[partnerOf(seat)] ?? [];
    const all = strengths([...mine, ...partner], view.manilha);
    const tops = countTops(all);
    const play = tops >= 2 || all.reduce((a, b) => a + b, 0) >= ELEVEN_TOTAL;
    return find('decideEleven').find((a) => a.play === play) ?? null;
  }

  const responses = find('respondBet');
  if (responses.length > 0) {
    const s = strengths(mine, view.manilha);
    const tops = countTops(s);
    const hasManilha = s.some((x) => x >= MANILHA_BASE);
    const total = s.reduce((a, b) => a + b, 0);
    const want = (response: 'accept' | 'raise' | 'run') => responses.find((a) => a.response === response);
    if (tops >= 2 && hasManilha && rng() < 0.2 && want('raise')) return want('raise') ?? null;
    if (hasManilha || tops >= 2 || total >= ACCEPT_TOTAL) return want('accept') ?? want('run') ?? responses[0] ?? null;
    return want('run') ?? want('accept') ?? responses[0] ?? null;
  }

  const blind = find('playBlind');
  if (blind.length > 0) return pick(blind, rng);

  const plays = find('play');
  if (plays.length === 0) return null;

  const s = strengths(mine, view.manilha);
  const tops = countTops(s);
  const request = find('requestBet')[0];
  if (request && tops >= 2 && rng() < 0.5) return request;

  // Cheapest card that wins the trick; otherwise the cheapest card.
  const manilha = view.manilha ?? DEFAULT_MANILHA;
  const str = (a: { card: Card }) => cardStrength(a.card, manilha);
  const byStrength = [...plays].sort((a, b) => str(a) - str(b));
  const best = view.table.reduce<{ seat: Seat; s: number } | null>((top, p) => {
    const v = cardStrength(p.card, manilha);
    return top === null || v > top.s ? { seat: p.seat, s: v } : top;
  }, null);
  if (best !== null && teamOf(best.seat) === teamOf(seat)) return byStrength[0] ?? null;
  const winning = byStrength.find((a) => best === null || str(a) > best.s);
  return winning ?? byStrength[0] ?? null;
}
