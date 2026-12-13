import { describe, expect, it } from 'vitest';
import { createMatch, reduce, seededShuffler } from '../src/index';
import type { Shuffler } from '../src/index';

const reverse: Shuffler = (deck) => [...deck].reverse();

describe('Shuffler', () => {
  it('seededShuffler is deterministic', () => {
    const deck = createMatch({ seed: 1 }).state.hand!.hands.flat();
    expect(seededShuffler(7)(deck)).toEqual(seededShuffler(7)(deck));
    expect(seededShuffler(7)(deck)).not.toEqual(seededShuffler(8)(deck));
  });
  it('createMatch and nextHand use the injected shuffler', () => {
    const seeded = createMatch({ seed: 5 });
    const { state, events } = createMatch({ seed: 5, shuffler: reverse });
    expect(state.hand!.hands).not.toEqual(seeded.state.hand!.hands);
    const ev = events[0]!;
    if (ev.type !== 'handStarted') throw new Error('type');
    expect(ev.hands).toEqual(state.hand!.hands);
    // reversed deck: first card dealt is the last card of the ordered deck
    expect(state.hand!.hands[0]![0]).toEqual({ rank: '3', suit: 'clubs' });
    const over = { ...state, phase: 'handOver' as const };
    const n1 = reduce(over, { type: 'nextHand' }, { shuffler: reverse }).state;
    const n2 = reduce(over, { type: 'nextHand' }).state;
    expect(n1.hand!.hands[0]![0]).toEqual({ rank: '3', suit: 'clubs' });
    expect(n2.hand!.hands).not.toEqual(n1.hand!.hands);
  });
});
