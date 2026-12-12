import type { DisplayState } from '../displayState';
import { displayScore } from './score';

/** Points at which the match is close to the end. */
const GAME_POINT = 12;
/** A team this close to GAME_POINT already counts as a tense match. */
const NEAR_END_SCORE = 9;

/**
 * True when the match is at a decisive moment, so the tense music should play. Only the stake already
 * in force counts; a request still waiting for an answer does not. It is tense when:
 *  - the hand is worth 12,
 *  - one team's score plus the hand's stake could end the match,
 *  - or one team already has 9 points or more.
 */
export function isTensionMoment({ scores, stake }: Pick<DisplayState, 'scores' | 'stake'>): boolean {
  if (stake >= GAME_POINT) return true;
  return scores.some((points) => displayScore(points) >= NEAR_END_SCORE || displayScore(points) + stake >= GAME_POINT);
}
