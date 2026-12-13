import Phaser from 'phaser';
import { createDeck } from '@truco/engine';
import type { Card, Suit } from '@truco/engine';
import { loadAudio } from '../ui/sfx';
import { isAutostart, newMatchSeed } from '../session';
import { CARD_BACK_KEY, CARD_PAD, CARD_SIZE, SHADOW_KEY, SHADOW_MARGIN, TEXTURE_SCALE, cardTextureKey } from '../layout';

const GLYPH: Record<Suit, string> = { clubs: '♣', hearts: '♥', spades: '♠', diamonds: '♦' };
const RED = '#c4161c';
const BLACK = '#16161a';
const PAPER = '#fdfbf4';
const BORDER = '#4a4a4a';
const BLUE_DARK = '#1b3a86';
const BLUE_RING = '#6f94e6';
const BLUE_RING_FAINT = 'rgba(111,148,230,0.45)';
const BLUE_LATTICE = 'rgba(120,150,220,0.35)';
const FONT = 'Georgia, "DejaVu Serif", serif';
/** Card corner radius and outline width, in logical px (scaled by TEXTURE_SCALE when drawn). */
const CORNER_RADIUS = 10;
const BORDER_WIDTH = 1.5;
const SYMBOLS = '"DejaVu Sans", "Segoe UI Symbol", "Noto Sans Symbols", Arial, sans-serif';

/** Rounded-rectangle path built with arcTo (CanvasRenderingContext2D.roundRect is missing in older browsers). */
function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const k = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + k, y);
  ctx.arcTo(x + w, y, x + w, y + h, k);
  ctx.arcTo(x + w, y + h, x, y + h, k);
  ctx.arcTo(x, y + h, x, y, k);
  ctx.arcTo(x, y, x + w, y, k);
  ctx.closePath();
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Paints the card outline and the paper inside it; returns the (scaled) border width. */
function drawCardBase(ctx: CanvasRenderingContext2D, w: number, h: number): number {
  const k = TEXTURE_SCALE;
  const bw = BORDER_WIDTH * k; // fully inside the texture on all four sides
  roundRect(ctx, 0, 0, w, h, CORNER_RADIUS * k);
  ctx.fillStyle = BORDER;
  ctx.fill();
  roundRect(ctx, bw, bw, w - 2 * bw, h - 2 * bw, CORNER_RADIUS * k - bw);
  ctx.fillStyle = PAPER;
  ctx.fill();
  return bw;
}

/** Diamond lattice over the whole pattern area. */
function drawLattice(ctx: CanvasRenderingContext2D, { x, y, w, h }: Rect): void {
  const k = TEXTURE_SCALE;
  ctx.strokeStyle = BLUE_LATTICE;
  ctx.lineWidth = 1 * k;
  const step = 12 * k;
  ctx.beginPath();
  for (let d = -h; d < w + h; d += step) {
    ctx.moveTo(x + d, y);
    ctx.lineTo(x + d + h, y + h);
    ctx.moveTo(x + d, y + h);
    ctx.lineTo(x + d + h, y);
  }
  ctx.stroke();
}

/** Emblem: the two overlapping rings of the original, repeated top and bottom as a faint tile, big in the middle of the card (`w` x `h`). */
function drawEmblem(ctx: CanvasRenderingContext2D, { y, h: ph }: Rect, w: number, h: number): void {
  const k = TEXTURE_SCALE;
  const ring = (cx: number, cy: number, r: number, lw: number, style: string): void => {
    ctx.strokeStyle = style;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.arc(cx - r * 0.62, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx + r * 0.62, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  };
  const mx = w / 2, my = h / 2;
  ring(mx, y + 12 * k, 11 * k, 3 * k, BLUE_RING_FAINT);
  ring(mx, y + ph - 12 * k, 11 * k, 3 * k, BLUE_RING_FAINT);
  ctx.fillStyle = BLUE_DARK;
  ctx.beginPath();
  ctx.ellipse(mx, my, 40 * k, 24 * k, 0, 0, Math.PI * 2);
  ctx.fill();
  ring(mx, my, 15 * k, 5 * k, BLUE_RING);
}

export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  preload(): void {
    loadAudio(this);
  }

  create(): void {
    for (const card of createDeck()) this.makeFace(card); // one face per card in the engine's deck
    this.makeBack();
    this.makeShadow();
    if (isAutostart()) this.scene.start('Table', { mode: 'local', seed: newMatchSeed() });
    else this.scene.start('Menu');
  }

  /**
   * A canvas texture at TEXTURE_SCALE x the logical card size plus `margin` (logical px) of transparent margin on
   * every side (so the outer edge is anti-aliased by the texture, also when the sprite is rotated). The returned
   * context is already translated past the margin: draw the card in 0..w, 0..h.
   */
  private canvas(key: string, margin: number = CARD_PAD): { ctx: CanvasRenderingContext2D; w: number; h: number; tex: Phaser.Textures.CanvasTexture } {
    const k = TEXTURE_SCALE;
    const w = CARD_SIZE.width * k;
    const h = CARD_SIZE.height * k;
    const pad = margin * k;
    const tex = this.textures.createCanvas(key, w + 2 * pad, h + 2 * pad)!;
    tex.setFilter(Phaser.Textures.FilterMode.LINEAR);
    const ctx = tex.getContext();
    ctx.translate(pad, pad);
    return { ctx, w, h, tex };
  }

  /** Soft dark blur in the shape of a card, drawn under the deck pile. */
  private makeShadow(): void {
    const k = TEXTURE_SCALE;
    const { ctx, w, tex } = this.canvas(SHADOW_KEY, SHADOW_MARGIN);
    // The shape is drawn far off-canvas; only its blurred shadow (shifted back by the same amount) lands on the texture.
    const far = 4000;
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = 7 * k;
    ctx.shadowOffsetX = far;
    roundRect(ctx, -far, 0, w, CARD_SIZE.height * k, CORNER_RADIUS * k);
    ctx.fillStyle = '#000';
    ctx.fill();
    tex.refresh();
  }

  private makeFace(card: Card): void {
    const { ctx, w, h, tex } = this.canvas(cardTextureKey(card));
    const k = TEXTURE_SCALE;
    const color = card.suit === 'hearts' || card.suit === 'diamonds' ? RED : BLACK;
    drawCardBase(ctx, w, h);
    const glyph = GLYPH[card.suit];
    const put = (s: string, x: number, y: number, size: number, family: string, rot: number): void => {
      ctx.save();
      ctx.translate(x * k, y * k);
      ctx.rotate(rot);
      ctx.font = `bold ${size * k}px ${family}`;
      ctx.fillStyle = color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(s, 0, 0);
      ctx.restore();
    };
    put(card.rank, 16, 20, 24, FONT, 0);
    put(glyph, 16, 44, 20, SYMBOLS, 0);
    const cw = CARD_SIZE.width;
    const ch = CARD_SIZE.height;
    put(card.rank, cw - 16, ch - 20, 24, FONT, Math.PI);
    put(glyph, cw - 16, ch - 44, 20, SYMBOLS, Math.PI);
    put(glyph, cw / 2, ch / 2, 56, SYMBOLS, 0);
    tex.refresh();
  }

  /** Back: thin border, white rim, and a blue field whose pattern runs edge to edge inside the rim. */
  private makeBack(): void {
    const { ctx, w, h, tex } = this.canvas(CARD_BACK_KEY);
    const k = TEXTURE_SCALE;
    const bw = drawCardBase(ctx, w, h);
    // Pattern area: inside the thin white rim, clipped to its rounded rectangle.
    const rim = bw + 2.5 * k;
    const rect: Rect = { x: rim, y: rim, w: w - 2 * rim, h: h - 2 * rim };
    ctx.save();
    roundRect(ctx, rect.x, rect.y, rect.w, rect.h, 7 * k);
    ctx.clip();
    ctx.fillStyle = BLUE_DARK;
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    drawLattice(ctx, rect);
    drawEmblem(ctx, rect, w, h);
    ctx.restore();
    // Thin white keyline just inside the pattern.
    roundRect(ctx, rect.x, rect.y, rect.w, rect.h, 7 * k);
    ctx.strokeStyle = PAPER;
    ctx.lineWidth = 1 * k;
    ctx.stroke();
    tex.refresh();
  }
}
