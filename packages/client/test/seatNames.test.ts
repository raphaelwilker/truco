import { describe, expect, it } from 'vitest';
import type { Seat } from '@truco/engine';
import type { RoomSeatInfo, RoomSnapshot } from '@truco/protocol';
import { LOCAL_SEATS, droppedNames, identityAt, lobbySeatLine, returnedNames, seatDisplay, victoryText } from '../src/ui/seatNames';

function room(seats: Array<Partial<RoomSeatInfo> & { name: string }>, phase: RoomSnapshot['phase'] = 'playing'): RoomSnapshot {
  return {
    code: 'BCDF',
    phase,
    creatorSeat: 0,
    seats: seats.map((s, i) => ({ seat: i as Seat, kind: 'human', connected: true, ...s })),
  };
}

describe('seatDisplay', () => {
  it('rotates the names so the viewer is screen seat 0', () => {
    const d = seatDisplay(room([{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }]), 2);
    expect(d.names).toEqual(['C', 'D', 'A', 'B']);
    expect(d.bots).toEqual([false, false, false, false]);
  });

  it('a bot seat shows "Bot N" with N = server seat + 1', () => {
    const d = seatDisplay(room([{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: '', kind: 'bot' }]), 0);
    expect(d.names[3]).toBe('Bot 4');
    expect(d.bots[3]).toBe(true);
  });

  it('an empty seat (lobby filler not yet a bot) is shown as its bot', () => {
    const d = seatDisplay(room([{ name: 'A' }, { name: '', kind: 'empty' }, { name: 'C' }, { name: 'D' }]), 1);
    expect(d.names).toEqual(['Bot 2', 'C', 'D', 'A']);
    expect(d.bots).toEqual([true, false, false, false]);
  });

  it('a disconnected human keeps its name (the bot only plays for it)', () => {
    const d = seatDisplay(room([{ name: 'A' }, { name: 'B', connected: false }, { name: 'C' }, { name: 'D' }]), 0);
    expect(d.names[1]).toBe('B');
    expect(d.bots[1]).toBe(false);
  });

  it('local seats are the fixed Juca / Bot 2 / Bot 3 / Bot 4', () => {
    expect(LOCAL_SEATS).toEqual({ names: ['Juca', 'Bot 2', 'Bot 3', 'Bot 4'], bots: [false, true, true, true] });
  });
});

describe('victoryText', () => {
  it('names the viewer and partner, or both opponents', () => {
    expect(victoryText(0, LOCAL_SEATS.names)).toBe('Você e o Bot 3 venceram a partida');
    expect(victoryText(1, LOCAL_SEATS.names)).toBe('Bot 2 e Bot 4 venceram a partida');
    expect(victoryText(0, ['Ana', 'Bia', 'Caio', 'Duda'])).toBe('Você e Caio venceram a partida');
    expect(victoryText(1, ['Ana', 'Bia', 'Caio', 'Duda'])).toBe('Bia e Duda venceram a partida');
  });
});

describe('presence', () => {
  it('droppedNames lists the other humans that are offline during a match', () => {
    const r = room([{ name: 'A' }, { name: 'B', connected: false }, { name: '', kind: 'bot', connected: false }, { name: 'D', connected: false }]);
    expect(droppedNames(r, 0)).toEqual(['B', 'D']);
    expect(droppedNames(r, 1)).toEqual(['D']);
    expect(droppedNames(room([{ name: 'A' }, { name: 'B', connected: false }], 'lobby'), 0)).toEqual([]);
  });

  it('returnedNames lists humans that were offline before and are back now', () => {
    const before = room([{ name: 'A' }, { name: 'B', connected: false }, { name: 'C', connected: false }, { name: 'D' }]);
    const after = room([{ name: 'A' }, { name: 'B' }, { name: 'C', connected: false }, { name: 'D' }]);
    expect(returnedNames(before, after, 0)).toEqual(['B']);
    expect(returnedNames(null, after, 0)).toEqual([]);
    expect(returnedNames(before, after, 1)).toEqual([]);
  });
});

describe('lobbySeatLine', () => {
  it('shows the name with você / criador / offline tags, or "vaga"', () => {
    const r = { ...room([{ name: 'Ana' }, { name: 'Bia', connected: false }, { name: '', kind: 'empty' }, { name: 'Duda' }], 'lobby'), yourSeat: 3 as Seat };
    expect(lobbySeatLine(r, 0)).toEqual({ name: 'Ana', tags: ['criador'], empty: false });
    expect(lobbySeatLine(r, 1)).toEqual({ name: 'Bia', tags: ['offline'], empty: false });
    expect(lobbySeatLine(r, 2)).toEqual({ name: 'vaga', tags: [], empty: true });
    expect(lobbySeatLine(r, 3)).toEqual({ name: 'Duda', tags: ['você'], empty: false });
  });
});

describe('identityAt', () => {
  it('one seat of a display, as its badge shows it', () => {
    expect(identityAt(LOCAL_SEATS, 0)).toEqual({ name: 'Juca', isBot: false });
    expect(identityAt(LOCAL_SEATS, 2)).toEqual({ name: 'Bot 3', isBot: true });
  });
});
