import Phaser from 'phaser';
import type { Suit } from '@truco/engine';
import { badgePosition } from '../layout';
import { isFastMode } from '../session';
import { SIGNAL_FACES } from './signalFaces';
import { makeText } from './text';

/** How long a signal face stays over the partner. */
export const SIGNAL_SHOW_MS = 3000;
const DEPTH = 240;
const POP_MS = 180;

/** The partner's signal: a big face over the partner's seat (screen seat 2) for a few seconds; a new one replaces it. */
export class SignalBubble {
  /** Dev builds only: every suit shown so far, oldest first, for the browser checks (a face is on screen only ~3 s). */
  readonly log: Suit[] = [];
  private readonly container: Phaser.GameObjects.Container;
  private readonly face: Phaser.GameObjects.Text;
  private hideTimer: Phaser.Time.TimerEvent | null = null;

  constructor(private readonly scene: Phaser.Scene) {
    const p = badgePosition(2);
    const g = scene.add.graphics();
    g.fillStyle(0x000000, 0.35).fillCircle(2, 4, 38);
    g.fillStyle(0xfff8e6, 1).fillCircle(0, 0, 38);
    g.lineStyle(3, 0xd9a441, 1).strokeCircle(0, 0, 38);
    this.face = makeText(scene, 0, 2, '', 46, '#000000', { fontStyle: 'normal', padding: { x: 4, y: 4 } });
    this.container = scene.add.container(p.x, p.y + 4, [g, this.face]).setDepth(DEPTH).setVisible(false);
  }

  /** The face on screen ('' when none); for the browser checks. */
  get shown(): string {
    return this.container.visible ? this.face.text : '';
  }

  show(suit: Suit): void {
    if (!this.container.active) return;
    if (import.meta.env.DEV) this.log.push(suit);
    this.hideTimer?.remove(false);
    this.scene.tweens.killTweensOf(this.container);
    this.face.setText(SIGNAL_FACES[suit]);
    this.container.setVisible(true).setScale(1).setAlpha(1);
    if (!isFastMode()) {
      this.container.setScale(0.3);
      this.scene.tweens.add({ targets: this.container, scale: 1, duration: POP_MS, ease: 'Back.easeOut' });
    }
    this.hideTimer = this.scene.time.delayedCall(SIGNAL_SHOW_MS, () => this.container.setVisible(false));
  }
}
