import { describe, expect, it } from 'vitest';
import {
  SEATS, chooseAction, createMatch, filterEvent, mulberry32, partnerOf, reduce, teamOf, viewFor,
} from '@truco/engine';
import type { Action, GameEvent, MatchState, Seat, Team } from '@truco/engine';
import {
  actionToServer, eventToScreen, screenSeat, screenTeam, serverSeat, viewToScreen,
} from '../src/perspective';

const VIEWERS: Seat[] = [0, 1, 2, 3];
const SEEDS = Array.from({ length: 30 }, (_, i) => i + 1);

const key = (a: Action) => JSON.stringify(a);

/** Plays a whole match with bots, calling `onStep` on every state and its events. */
function simulate(
  seed: number,
  initialScores: [number, number] | undefined,
  onStep: (s: MatchState, events: GameEvent[]) => void,
): { sawSpecial: Set<string>; sawFold: boolean } {
  const rng = mulberry32(seed * 7919);
  let { state, events } = createMatch({ seed, initialScores });
  const sawSpecial = new Set<string>();
  let sawFold = false;
  onStep(state, events);
  for (let i = 0; i < 3000 && state.phase !== 'matchOver'; i++) {
    if (state.hand) sawSpecial.add(state.hand.special);
    let action: Action | null = state.phase === 'handOver' ? { type: 'nextHand' } : null;
    if (!action && rng() < 0.15) {
      // force some folds: bots never fold on their own
      action = SEATS.flatMap((s) => viewFor(state, s).legal).find((a) => a.type === 'fold') ?? null;
    }
    for (const s of SEATS) {
      if (action) break;
      action = chooseAction(viewFor(state, s), rng);
    }
    if (!action) throw new Error('stuck');
    if (action.type === 'fold') sawFold = true;
    ({ state, events } = reduce(state, action));
    onStep(state, events);
  }
  return { sawSpecial, sawFold };
}

describe('seat/team mapping', () => {
  it('screenSeat / serverSeat are inverse and put the viewer at 0', () => {
    for (const v of VIEWERS) {
      expect(screenSeat(v, v)).toBe(0);
      for (const s of SEATS) expect(serverSeat(screenSeat(s, v), v)).toBe(s);
      expect(screenSeat(partnerOf(v), v)).toBe(2);
      expect(screenTeam(teamOf(v), v)).toBe(0);
    }
  });
});

describe('viewer 0 is identity', () => {
  it('viewToScreen and eventToScreen return equal values', () => {
    for (const seed of SEEDS) {
      simulate(seed, undefined, (s, events) => {
        const v = viewFor(s, 0);
        expect(viewToScreen(v)).toEqual(v);
        for (const e of events) expect(eventToScreen(filterEvent(e, 0), 0)).toEqual(filterEvent(e, 0));
      });
    }
  });
});

describe('perspective property over simulated matches', () => {
  const cases: Array<[string, [number, number] | undefined]> = [
    ['default', undefined], ['11-5', [11, 5]], ['5-11', [5, 11]], ['11-11', [11, 11]],
  ];
  for (const [label, init] of cases) {
    for (const viewer of VIEWERS) {
      it(`viewer ${viewer}, scores ${label}`, () => {
        const specials = new Set<string>();
        let folds = false;
        for (const seed of SEEDS) {
          const r = simulate(seed, init, (s, events) => {
            const real = viewFor(s, viewer);
            const scr = viewToScreen(real);
            const myTeam = teamOf(viewer);
            expect(scr.seat).toBe(0);
            expect(scr.scores[0]).toBe(s.scores[myTeam]);
            expect(scr.scores[1]).toBe(s.scores[1 - myTeam]);
            if (s.hand && s.hand.special !== 'iron') expect(scr.hands[0]).toEqual(s.hand.hands[viewer]);
            expect(scr.hands[0]).toEqual(real.hands[viewer]);
            for (const a of scr.legal) {
              if (a.type !== 'nextHand') expect(a.seat).toBe(0);
              expect(real.legal.map(key)).toContain(key(actionToServer(a, viewer)));
            }
            expect(scr.legal.length).toBe(real.legal.length);
            for (const a of real.legal) {
              // round trip server -> screen -> server
              const back = scr.legal.map((x) => actionToServer(x, viewer)).map(key);
              expect(back).toContain(key(a));
            }
            SEATS.forEach((sv) => {
              const sc = screenSeat(sv, viewer);
              expect(scr.handSizes[sc]).toBe(real.handSizes[sv]);
              expect(scr.folded[sc]).toBe(real.folded[sv]);
              expect(scr.hands[sc]).toEqual(real.hands[sv]);
            });
            expect(scr.turn).toBe(real.turn === null ? null : screenSeat(real.turn, viewer));
            expect(scr.table.map((p) => p.seat)).toEqual(real.table.map((p) => screenSeat(p.seat, viewer)));
            expect(scr.trickResults).toEqual(
              real.trickResults.map((t) => (t === null ? null : screenTeam(t, viewer))),
            );
            expect(scr.winner).toBe(real.winner === null ? null : screenTeam(real.winner, viewer));
            if (real.pendingBet) {
              expect(scr.pendingBet).toEqual({
                requester: screenSeat(real.pendingBet.requester, viewer),
                toTeam: screenTeam(real.pendingBet.toTeam, viewer),
                proposed: real.pendingBet.proposed,
              });
            } else expect(scr.pendingBet).toBeNull();

            // events
            for (const e of events) {
              const fe = filterEvent(e, viewer);
              const se = eventToScreen(fe, viewer);
              expect(se.type).toBe(e.type);
              if (e.type === 'cardPlayed' || e.type === 'folded' || e.type === 'betRequested' || e.type === 'betRaised') {
                expect((se as typeof e).seat).toBe(screenSeat(e.seat, viewer));
                if (e.seat === viewer) expect((se as typeof e).seat).toBe(0);
              }
              if (e.type === 'handStarted' && se.type === 'handStarted') {
                expect(se.dealer).toBe(screenSeat(e.dealer, viewer));
                expect(se.scores).toEqual([e.scores[myTeam], e.scores[1 - myTeam]]);
                expect(se.hands[0]).toEqual(fe.type === 'handStarted' ? fe.hands[viewer] : null);
                if (e.elevenTeam !== null) expect(se.elevenTeam).toBe(screenTeam(e.elevenTeam, viewer));
                else expect(se.elevenTeam).toBeNull();
              }
              if (e.type === 'elevenDecision' && se.type === 'elevenDecision') {
                expect(se.team).toBe(screenTeam(e.team, viewer));
              }
              if (e.type === 'trickEnded' && se.type === 'trickEnded') {
                expect(se.winner).toBe(e.winner === null ? null : screenSeat(e.winner, viewer));
              }
              if (e.type === 'handEnded' && se.type === 'handEnded') {
                expect(se.winner).toBe(e.winner === null ? null : screenTeam(e.winner, viewer));
                if (e.winner === myTeam) expect(se.winner).toBe(0);
                expect(se.scores).toEqual([e.scores[myTeam], e.scores[1 - myTeam]]);
              }
              if (e.type === 'matchEnded' && se.type === 'matchEnded') {
                expect(se.winner).toBe(screenTeam(e.winner, viewer));
                if (e.winner === myTeam) expect(se.winner).toBe(0);
              }
            }
          });
          r.sawSpecial.forEach((x) => specials.add(x));
          folds ||= r.sawFold;
        }
        if (label === 'default') { expect(specials.has('none')).toBe(true); expect(specials.has('eleven')).toBe(true); }
        if (label === '11-5' || label === '5-11') expect(specials.has('eleven')).toBe(true);
        if (label === '11-11') expect(specials.has('iron')).toBe(true);
        if (label === 'default') expect(folds).toBe(true);
      });
    }
  }
});

describe('eventToScreen exhaustiveness', () => {
  it('throws on an unknown event type', () => {
    expect(() => eventToScreen({ type: 'bogus' } as unknown as GameEvent, 1)).toThrow();
  });
  it('flips team for odd viewers', () => {
    const t: Team = 0;
    expect(screenTeam(t, 1)).toBe(1);
  });
});
