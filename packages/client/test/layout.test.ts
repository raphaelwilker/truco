import { describe, expect, it } from 'vitest';
import type { Seat } from '@truco/engine';
import { CARD_SIZE, DECK_POS, SCALE, TEXTURE_SCALE, VIRA_PAIR_RECT, VIRA_POS, FELT, cardCorners, deckLayerPosition, handCardPositions, pileLayers, seatAnchor, tablePlayAngle, tablePlayPosition } from '../src/layout';

const seats: Seat[] = [0, 1, 2, 3];

describe('vira + deck pile rect', () => {
  const inside = (p: { x: number; y: number }): boolean => {
    const r = VIRA_PAIR_RECT;
    return p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height;
  };

  it('contains every corner of the rotated vira and of every layer of the deck pile', () => {
    for (const p of cardCorners(VIRA_POS, VIRA_POS.angle, SCALE.centre)) expect(inside(p)).toBe(true);
    for (const l of pileLayers()) {
      for (const p of cardCorners(deckLayerPosition(l), DECK_POS.angle + l.angle, SCALE.centre)) expect(inside(p)).toBe(true);
    }
  });

  it('is tight: not much larger than the two cards need', () => {
    expect(VIRA_PAIR_RECT.width).toBeLessThan(200);
    expect(VIRA_PAIR_RECT.height).toBeLessThan(160);
  });
});

describe('layout', () => {
  it('places seats around the table', () => {
    expect(seatAnchor(0).y).toBeGreaterThan(600);
    expect(seatAnchor(2).y).toBeLessThan(120);
    expect(seatAnchor(1).x).toBeGreaterThan(1000);
    expect(seatAnchor(3).x).toBeLessThan(280);
  });

  it('fans the hand symmetrically around the anchor', () => {
    const ps = handCardPositions(0, 3);
    expect(ps).toHaveLength(3);
    expect(ps[0]!.x).toBeLessThan(ps[1]!.x);
    expect(ps[1]!.x).toBeLessThan(ps[2]!.x);
    const cx = seatAnchor(0).x;
    expect(ps[0]!.x - cx).toBeCloseTo(-(ps[2]!.x - cx));
    expect(ps[1]!.x).toBeCloseTo(cx);
  });

  it('handles empty and single hands', () => {
    expect(handCardPositions(1, 0)).toEqual([]);
    expect(handCardPositions(1, 1)).toHaveLength(1);
  });

  /** Half-extents of the axis-aligned box around the card played by `seat` (rotated by its play angle). */
  const playedCardBox = (seat: Seat): { x: number; y: number; hw: number; hh: number } => {
    const p = tablePlayPosition(seat);
    const rad = (tablePlayAngle(seat) * Math.PI) / 180;
    const cw = CARD_SIZE.width * SCALE.table * TEXTURE_SCALE;
    const ch = CARD_SIZE.height * SCALE.table * TEXTURE_SCALE;
    return {
      x: p.x,
      y: p.y,
      hw: (Math.abs(Math.cos(rad)) * cw + Math.abs(Math.sin(rad)) * ch) / 2,
      hh: (Math.abs(Math.sin(rad)) * cw + Math.abs(Math.cos(rad)) * ch) / 2,
    };
  };

  it('plays each seat at a distinct spot', () => {
    expect(new Set(seats.map((s) => `${tablePlayPosition(s).x},${tablePlayPosition(s).y}`)).size).toBe(4);
  });

  it('keeps played cards clear of the vira + deck pair', () => {
    const r = VIRA_PAIR_RECT;
    for (const seat of seats) {
      const b = playedCardBox(seat);
      const overlapX = b.x + b.hw > r.x && b.x - b.hw < r.x + r.width;
      const overlapY = b.y + b.hh > r.y && b.y - b.hh < r.y + r.height;
      expect(overlapX && overlapY, `seat ${seat} overlaps the vira pair`).toBe(false);
    }
  });

  it('keeps played cards on the felt', () => {
    for (const seat of seats) {
      const b = playedCardBox(seat);
      expect(b.x - b.hw).toBeGreaterThan(FELT.x);
      expect(b.x + b.hw).toBeLessThan(FELT.x + FELT.width);
      expect(b.y - b.hh).toBeGreaterThan(FELT.y);
      expect(b.y + b.hh).toBeLessThan(FELT.y + FELT.height);
    }
  });

  it('puts each played card nearer its own seat than any other played card is', () => {
    for (const seat of seats) {
      const a = seatAnchor(seat);
      const own = tablePlayPosition(seat);
      for (const other of seats) {
        if (other === seat) continue;
        const q = tablePlayPosition(other);
        expect(Math.hypot(own.x - a.x, own.y - a.y)).toBeLessThan(Math.hypot(q.x - a.x, q.y - a.y));
      }
    }
  });

  it('puts each played card on its own side of the vira + deck pair', () => {
    const r = VIRA_PAIR_RECT;
    const cx = r.x + r.width / 2;
    const cy = r.y + r.height / 2;
    expect(tablePlayPosition(0).y).toBeGreaterThan(cy);
    expect(tablePlayPosition(2).y).toBeLessThan(cy);
    expect(tablePlayPosition(1).x).toBeGreaterThan(cx);
    expect(tablePlayPosition(3).x).toBeLessThan(cx);
  });
});
