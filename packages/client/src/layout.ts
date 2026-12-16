import type { Card, Seat } from '@truco/engine';

export const STAGE = { width: 1280, height: 720 } as const;
export const CARD_BACK_KEY = 'card-back';
/** Logical card size in stage pixels at scale 1 (the textures are baked at TEXTURE_SCALE times this). */
export const CARD_SIZE = { width: 96, height: 136 } as const;
/**
 * Card textures are baked at 2x and displayed scaled down. That only smooths the downscaling: the backbuffer is
 * STAGE-sized and FIT-scaled by the browser, so it does not add resolution on HiDPI screens.
 */
export const TEXTURE_SCALE = 2;
/** Transparent margin (logical px) around the card inside each texture, so the texture itself anti-aliases the outer edge. */
export const CARD_PAD = 1;
export const SHADOW_KEY = 'pile-shadow';
/** Extra room (logical px) around the card in the soft pile-shadow texture. */
export const SHADOW_MARGIN = 12;
/** Display scales (they include the 1/TEXTURE_SCALE factor). */
export const SCALE = {
  hand: 1 / TEXTURE_SCALE,
  side: 0.85 / TEXTURE_SCALE,
  table: 0.9 / TEXTURE_SCALE,
  centre: 0.85 / TEXTURE_SCALE,
  /** The partner's cards in the "Mão de onze" dialog. */
  dialogPartner: 0.8 / TEXTURE_SCALE,
  /** A collected trick shrinks to this as it flies to the winner. */
  collect: 0.5 / TEXTURE_SCALE,
} as const;

/**
 * Depth (z-order). The table centre: the face-up vira, then the deck pile on top of it (below every played card).
 * Above the table: the partner's signal face, the chat button, the signal button (its faces and refusal notice),
 * then the open chat (below the "Reconectando…" overlay).
 */
export const DEPTH = { vira: 5, deck: 6, signalBubble: 240, chatButton: 250, signals: 260, chatPanel: 800 } as const;

export interface Point {
  x: number;
  y: number;
}

export interface Placement extends Point {
  angle: number;
}

/** Display scale of a card in `seat`'s hand: the player's own hand is larger than the opponents'. */
export function handScale(seat: Seat): number {
  return seat === 0 ? SCALE.hand : SCALE.side;
}

const toRadians = (degrees: number): number => (degrees * Math.PI) / 180;

/** `offset` rotated by `angleDeg` degrees around the origin. */
export function rotate(offset: Point, angleDeg: number): Point {
  const rad = toRadians(angleDeg);
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return { x: offset.x * cos - offset.y * sin, y: offset.x * sin + offset.y * cos };
}

export function cardTextureKey(card: Card): string {
  return `card-${card.rank}-${card.suit}`;
}

const ANCHORS: Record<Seat, Placement> = {
  0: { x: 640, y: 640, angle: 0 },
  1: { x: 1010, y: 340, angle: -90 },
  2: { x: 640, y: 80, angle: 180 },
  3: { x: 270, y: 340, angle: 90 },
};

export function seatAnchor(seat: Seat): Placement {
  return { ...ANCHORS[seat] };
}

/** Fan of `count` cards centered on the seat anchor, along the seat's own horizontal axis. */
export function handCardPositions(seat: Seat, count: number): Placement[] {
  const a = ANCHORS[seat];
  const spacing = seat === 0 ? 110 : 56;
  const rad = toRadians(a.angle);
  const ux = Math.cos(rad);
  const uy = Math.sin(rad);
  const out: Placement[] = [];
  for (let i = 0; i < count; i++) {
    const t = i - (count - 1) / 2;
    const arc = seat === 0 ? Math.abs(t) * Math.abs(t) * 4 : 0;
    // local "down" for the seat (away from the table center) is (-sin, cos) rotated; arc pulls edges outward
    out.push({
      x: a.x + ux * t * spacing - Math.sin(rad) * arc,
      y: a.y + uy * t * spacing + Math.cos(rad) * arc,
      angle: a.angle + (seat === 0 ? t * 6 : 0),
    });
  }
  return out;
}

const PLAY: Record<Seat, Point> = {
  0: { x: 650, y: 500 },
  1: { x: 802, y: 365 },
  2: { x: 630, y: 212 },
  3: { x: 474, y: 355 },
};

/** Where a seat's played card lands: on that seat's side of the felt, around the vira + deck pair. */
export function tablePlayPosition(seat: Seat): Point {
  return { ...PLAY[seat] };
}

/** Green felt rectangle (the darker rim is drawn around it). */
export const FELT = { x: 240, y: 130, width: 800, height: 450 } as const;
/** Right-hand HUD panel. */
export const PANEL = { x: 1085, y: 100, width: 180, height: 470 } as const;
/** The vira (face-up, tilted) with the deck (face-down, opposite tilt) lying partly on top of it, at the table centre. */
export const VIRA_POS = { x: 608, y: 364, angle: -20 } as const;
export const DECK_POS = { x: 676, y: 352, angle: 10 } as const;
/** The face-down deck is a pile of card backs: each layer sits a little up-left of the one below and is slightly rotated. */
export const PILE = {
  /** Offset of each layer from the one below, in the pile's own (rotated) frame, stage px. */
  step: { x: -1, y: -1.4 },
  /** Per-layer rotation jitter in degrees, bottom to top (fixed, so the pile looks the same every time). */
  jitter: [-1.2, 0.9, -0.6, 1.4, -0.9, 1.1, 0.4],
  /** Soft shadow offset in the pile's frame, stage px. */
  shadow: { x: 2, y: 3 },
} as const;

export interface PileLayer extends Placement {}

/** Local placement of every layer of the pile, bottom first (the last one is the top card). */
export function pileLayers(): PileLayer[] {
  return PILE.jitter.map((angle, i) => ({ x: PILE.step.x * i, y: PILE.step.y * i, angle }));
}

/** Stage position of a pile layer's centre: its local offset rotated into the deck's frame. */
export function deckLayerPosition(layer: Point): Point {
  const offset = rotate(layer, DECK_POS.angle);
  return { x: DECK_POS.x + offset.x, y: DECK_POS.y + offset.y };
}

/** The four corners of a card (display size `scale` * texture size, padding excluded) centred at `pos`, rotated by `angle` degrees. */
export function cardCorners(pos: Point, angle: number, scale: number): Point[] {
  const hw = (CARD_SIZE.width * TEXTURE_SCALE * scale) / 2;
  const hh = (CARD_SIZE.height * TEXTURE_SCALE * scale) / 2;
  const corners: Point[] = [
    { x: -hw, y: -hh },
    { x: hw, y: -hh },
    { x: hw, y: hh },
    { x: -hw, y: hh },
  ];
  return corners.map((c) => {
    const r = rotate(c, angle);
    return { x: pos.x + r.x, y: pos.y + r.y };
  });
}

/** Axis-aligned box around the rotated vira and every layer of the deck pile. */
export function viraPairRect(): { x: number; y: number; width: number; height: number } {
  const corners = cardCorners(VIRA_POS, VIRA_POS.angle, SCALE.centre);
  for (const l of pileLayers()) corners.push(...cardCorners(deckLayerPosition(l), DECK_POS.angle + l.angle, SCALE.centre));
  const xs = corners.map((c) => c.x);
  const ys = corners.map((c) => c.y);
  const x = Math.floor(Math.min(...xs));
  const y = Math.floor(Math.min(...ys));
  return { x, y, width: Math.ceil(Math.max(...xs)) - x, height: Math.ceil(Math.max(...ys)) - y };
}

/** Box that contains the vira and the whole deck pile (derived from their rotated corners). */
export const VIRA_PAIR_RECT = viraPairRect();
/** The chat button, top right (the HUD's third icon on the table, alone in the lobby and end screens). */
export const CHAT_ICON = { x: 1234, y: 46 } as const;
/** Where a refused signal's reason shows (left end of the line), above the open row of faces. */
export const SIGNAL_NOTICE = { x: 20, y: 412 } as const;
/** Centre of the lower-left round buttons. */
export const BUTTONS = { truco: { x: 200, y: 640 }, run: { x: 90, y: 640 } } as const;

/** Badge (avatar + name) position for each seat, kept clear of the hands and the panel. */
const BADGES: Record<Seat, Point> = {
  0: { x: 850, y: 650 },
  1: { x: 1010, y: 520 },
  2: { x: 850, y: 70 },
  3: { x: 270, y: 520 },
};

export function badgePosition(seat: Seat): Point {
  return { ...BADGES[seat] };
}

const PLAY_ANGLE: Record<Seat, number> = { 0: -4, 1: -84, 2: 176, 3: 94 };

/** Final rotation of a card lying on the table in front of `seat`. */
export function tablePlayAngle(seat: Seat): number {
  return PLAY_ANGLE[seat];
}
