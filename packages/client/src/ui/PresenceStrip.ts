import Phaser from 'phaser';
import type { Seat } from '@truco/engine';
import type { RoomSnapshot } from '@truco/protocol';
import { droppedNames, returnedNames } from './seatNames';
import { makeText } from './text';

/** How long "Fulano voltou" stays on the strip. */
const RETURNED_NOTICE_MS = 4000;
/** The redraw that removes "voltou" runs this much after it expires, so the time check surely sees it expired. */
const EXPIRY_MARGIN_MS = 50;

/** Online table strip: who dropped (a bot plays for them) for as long as they are away, and who came back, briefly. */
export class PresenceStrip {
  private readonly text: Phaser.GameObjects.Text;
  private room: RoomSnapshot | null = null;
  private viewer: Seat | null = null;
  private returnedLine = '';
  private returnedUntil = 0;

  constructor(private readonly scene: Phaser.Scene) {
    this.text = makeText(scene, 420, 34, '', 16, '#ffe3a8', { backgroundColor: '#000000aa', padding: { x: 12, y: 6 }, align: 'center' })
      .setDepth(300)
      .setVisible(false);
  }

  /** A new room state (seen by `viewer`): note who came back since the previous one, then redraw. */
  update(room: RoomSnapshot, viewer: Seat | null): void {
    const back = returnedNames(this.room, room, viewer);
    if (back.length > 0) {
      this.returnedLine = back.map((n) => `${n} voltou`).join('\n');
      this.returnedUntil = this.scene.time.now + RETURNED_NOTICE_MS;
      this.scene.time.delayedCall(RETURNED_NOTICE_MS + EXPIRY_MARGIN_MS, () => this.render());
    }
    this.room = room;
    this.viewer = viewer;
    this.render();
  }

  /** The text on screen ('' when hidden); for the browser checks. */
  get shown(): string {
    return this.text.visible ? this.text.text : '';
  }

  private render(): void {
    if (!this.room || !this.text.active) return;
    const lines = droppedNames(this.room, this.viewer).map((n) => `${n} caiu — o bot joga por ele`);
    if (this.scene.time.now < this.returnedUntil && this.returnedLine) lines.push(this.returnedLine);
    this.text.setText(lines.join('\n')).setVisible(lines.length > 0);
  }
}
