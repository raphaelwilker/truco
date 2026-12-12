import { chooseAction, createMatch, legalActions, mulberry32, reduce, viewFor } from '../src/index';
import type { Action, GameEvent, MatchState, Seat } from '../src/index';

export interface SimStats {
  ironHands: number;
  elevenHands: number;
  drawHands: number;
}

const SEATS: Seat[] = [0, 1, 2, 3];
const MAX_STEPS = 2000;

/** Plays a whole match with 4 bots; sends `nextHand` automatically. Throws past 2000 steps. */
export function simulateMatch(
  seed: number,
  opts: {
    initialScores?: [number, number];
    /** Rewrites the freshly created match (e.g. to rig a deal). */
    setup?: (state: MatchState) => MatchState;
    /** Actions applied before the bots take over (the bots never produce a 3-trick draw on their own). */
    script?: Action[];
    /** Human-seat stand-ins; each folds with probability `chance` at every step where fold is legal for it. */
    folders?: { seat: Seat; chance: number }[];
    /** Called after every applied action, with the state it was applied to and the one it produced. */
    onStep?: (step: { before: MatchState; action: Action; after: MatchState; events: GameEvent[] }) => void;
  } = {},
): { state: MatchState; steps: number; stats: SimStats } {
  const rng = mulberry32(seed ^ 0x9e3779b9);
  const stats: SimStats = { ironHands: 0, elevenHands: 0, drawHands: 0 };
  const tally = (events: ReturnType<typeof reduce>['events']): void => {
    for (const e of events) {
      if (e.type === 'handStarted') {
        if (e.special === 'iron') stats.ironHands++;
        if (e.special === 'eleven') stats.elevenHands++;
      } else if (e.type === 'handEnded' && e.winner === null) stats.drawHands++;
    }
  };
  let { state, events } = createMatch({ seed, ...(opts.initialScores ? { initialScores: opts.initialScores } : {}) });
  if (opts.setup) state = opts.setup(state);
  tally(events);
  const script = [...(opts.script ?? [])];
  let steps = 0;
  while (state.phase !== 'matchOver') {
    if (++steps > MAX_STEPS) throw new Error(`simulation exceeded ${MAX_STEPS} steps (seed ${seed})`);
    let action: Action | null = script.shift() ?? (state.phase === 'handOver' ? { type: 'nextHand' } : null);
    for (const f of opts.folders ?? []) {
      if (action) break;
      const fold = legalActions(state, f.seat).find((a) => a.type === 'fold');
      if (fold && rng() < f.chance) action = fold;
    }
    for (const seat of SEATS) {
      if (action) break;
      action = chooseAction(viewFor(state, seat), rng);
    }
    if (!action) throw new Error(`no seat can act (seed ${seed}, phase ${state.phase})`);
    const before = state;
    ({ state, events } = reduce(state, action));
    tally(events);
    opts.onStep?.({ before, action, after: state, events });
  }
  return { state, steps, stats };
}
