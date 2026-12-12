import Phaser from 'phaser';
import type { Card, Seat } from '@truco/engine';
import { CARD_BACK_KEY, cardTextureKey, handCardPositions, handScale } from '../layout';

const HOVER_LIFT = 16;

/** One seat's hand: face-up when `cards` is non-null, otherwise `size` face-down backs. */
export class HandView {
  private images: Phaser.GameObjects.Image[] = [];
  private flags: boolean[] = [];
  private baseY: number[] = [];
  onSlotClick: (slot: number) => void = () => {};

  constructor(private readonly scene: Phaser.Scene, private readonly seat: Seat) {}

  update(cards: Card[] | null, size: number): void {
    for (const im of this.images) im.destroy();
    const n = cards ? cards.length : size;
    const scale = handScale(this.seat);
    const placements = handCardPositions(this.seat, n);
    this.baseY = placements.map((p) => p.y);
    this.images = placements.map((p, i) => {
      const im = this.scene.add
        .image(p.x, p.y, cards ? cardTextureKey(cards[i]!) : CARD_BACK_KEY)
        .setAngle(p.angle)
        .setScale(scale)
        .setDepth(10 + i);
      if (this.seat === 0) {
        im.setInteractive({ useHandCursor: true });
        im.on('pointerdown', () => this.onSlotClick(i));
        im.on('pointerover', () => this.flags[i] && im.setY(this.baseY[i]! - HOVER_LIFT));
        im.on('pointerout', () => im.setY(this.baseY[i]!));
      }
      return im;
    });
    this.flags = [];
    this.applyFlags();
  }

  /** Which slots may be clicked (affects cursor and hover lift only; the scene validates the click). */
  setClickable(flags: boolean[]): void {
    this.flags = flags;
    this.applyFlags();
  }

  private applyFlags(): void {
    this.images.forEach((im, i) => {
      if (!im.input) return;
      const on = this.flags[i] === true;
      im.input.cursor = on ? 'pointer' : 'default';
      if (!on) im.setY(this.baseY[i]!);
    });
  }
}
