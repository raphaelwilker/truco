import type { Phase } from '@truco/engine';

/** Whether a hand is being played, or decided on a mão de onze: the phases where partners may signal. */
export const isHandInProgress = (phase: Phase | undefined): boolean => phase === 'inHand' || phase === 'elevenDecision';
