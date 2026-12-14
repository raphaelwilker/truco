import Phaser from 'phaser';
import type { Suit } from '@truco/engine';
import type { Point } from '../layout';
import { SIGNAL_FACES, SIGNAL_SUITS } from './signalFaces';
import { makeText } from './text';

/** The round "face" button, above the CORRER/TRUCO buttons and left of the opponent's badge. */
export const SIGNAL_BUTTON = { x: 145, y: 545, radius: 28 } as const;
/** The four faces open in a row above the button. */
const ROW = { y: 455, spacing: 56, radius: 24 } as const;
const DEPTH = 260;

/** Partner signals (online): a round button that opens the four faces; picking one sends it and closes the row. */
export class SignalPanel {
  private readonly button: Phaser.GameObjects.Container;
  private readonly buttonFace: Phaser.GameObjects.Graphics;
  private readonly row: Phaser.GameObjects.Container;
  private enabled = false;

  constructor(
    scene: Phaser.Scene,
    private readonly onPick: (suit: Suit) => void,
  ) {
    const { x, y, radius } = SIGNAL_BUTTON;
    this.buttonFace = scene.add.graphics();
    const icon = makeText(scene, 0, 1, '🙂', 26, '#000000', { fontStyle: 'normal', padding: { x: 2, y: 2 } });
    this.button = scene.add.container(x, y, [this.buttonFace, icon]).setSize(radius * 2, radius * 2).setDepth(DEPTH);
    this.button.setInteractive({ useHandCursor: true });
    this.button.on('pointerdown', () => this.enabled && this.toggle());

    const points = this.facePoints();
    const left = points[0]!.x - ROW.radius - 8;
    const width = points.at(-1)!.x + ROW.radius + 8 - left;
    const bg = scene.add.graphics();
    bg.fillStyle(0x000000, 0.4).fillRoundedRect(left + 3, ROW.y - ROW.radius - 8 + 5, width, ROW.radius * 2 + 16, 16);
    bg.fillStyle(0x1b120b, 0.95).fillRoundedRect(left, ROW.y - ROW.radius - 8, width, ROW.radius * 2 + 16, 16);
    bg.lineStyle(2, 0xd9a441, 1).strokeRoundedRect(left, ROW.y - ROW.radius - 8, width, ROW.radius * 2 + 16, 16);
    const faces = SIGNAL_SUITS.map((suit, i) => {
      const p = points[i]!;
      const g = scene.add.graphics();
      g.fillStyle(0xfff8e6, 1).fillCircle(0, 0, ROW.radius);
      const t = makeText(scene, 0, 1, SIGNAL_FACES[suit], 28, '#000000', { fontStyle: 'normal', padding: { x: 2, y: 2 } });
      const c = scene.add.container(p.x, p.y, [g, t]).setSize(ROW.radius * 2, ROW.radius * 2);
      c.setInteractive({ useHandCursor: true });
      c.on('pointerdown', () => this.pick(suit));
      c.on('pointerover', () => c.setScale(1.12));
      c.on('pointerout', () => c.setScale(1));
      return c;
    });
    this.row = scene.add.container(0, 0, [bg, ...faces]).setDepth(DEPTH).setVisible(false);
    this.setEnabled(false);
  }

  get isOpen(): boolean {
    return this.row.visible;
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  /** Stage points of the faces, in SIGNAL_SUITS order (for the browser checks). */
  facePoints(): Point[] {
    const first = SIGNAL_BUTTON.x - (ROW.spacing * (SIGNAL_SUITS.length - 1)) / 2;
    return SIGNAL_SUITS.map((_, i) => ({ x: first + i * ROW.spacing, y: ROW.y }));
  }

  /** Disabled: grey, and the row of faces closes. */
  setEnabled(on: boolean): void {
    this.enabled = on;
    const g = this.buttonFace.clear();
    const { radius } = SIGNAL_BUTTON;
    g.fillStyle(0x000000, 0.4).fillCircle(2, 4, radius);
    g.fillStyle(on ? 0xf2b632 : 0x6b625a, 1).fillCircle(0, 0, radius);
    g.fillStyle(on ? 0xfff8e6 : 0x8f857a, 1).fillCircle(0, 0, radius - 5);
    this.button.setAlpha(on ? 1 : 0.5);
    if (this.button.input) this.button.input.cursor = on ? 'pointer' : 'default';
    if (!on) this.row.setVisible(false);
  }

  private toggle(): void {
    this.row.setVisible(!this.row.visible);
  }

  private pick(suit: Suit): void {
    if (!this.enabled || !this.row.visible) return;
    this.row.setVisible(false);
    this.onPick(suit);
  }
}
