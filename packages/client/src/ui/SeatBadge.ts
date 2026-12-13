import Phaser from 'phaser';
import type { Seat } from '@truco/engine';
import { TEAM_COLOR } from './Hud';
import { makeText } from './text';

/** Who sits in a seat, as the badge shows it. */
export interface SeatIdentity {
  name: string;
  isBot: boolean;
}

const FOLDED_LABEL = 'Correu';
const FOLDED_ALPHA = 0.45;

/** Avatar tile (drawn with shapes) plus the seat's name. */
export class SeatBadge {
  readonly container: Phaser.GameObjects.Container;
  private readonly foldedLabel: Phaser.GameObjects.Text;
  private readonly avatar: Phaser.GameObjects.Graphics;
  private readonly nameText: Phaser.GameObjects.Text;
  private identity: SeatIdentity;

  constructor(scene: Phaser.Scene, readonly seat: Seat, x: number, y: number, identity: SeatIdentity) {
    this.identity = { ...identity };
    this.avatar = scene.add.graphics();
    this.drawAvatar();
    this.nameText = makeText(scene, 0, 44, identity.name, 16, '#f7f1df');
    this.nameText.setStroke('#120a05', 4);
    this.foldedLabel = makeText(scene, 0, -46, FOLDED_LABEL, 14, '#ffb4a8').setStroke('#120a05', 4).setVisible(false);
    this.container = scene.add.container(x, y, [this.avatar, this.nameText, this.foldedLabel]);
  }

  /** New name or avatar (online seats); a no-op when nothing changed. */
  setIdentity(identity: SeatIdentity): void {
    if (identity.name === this.identity.name && identity.isBot === this.identity.isBot) return;
    const redraw = identity.isBot !== this.identity.isBot;
    this.identity = { ...identity };
    this.nameText.setText(identity.name);
    if (redraw) this.drawAvatar();
  }

  private drawAvatar(): void {
    const g = this.avatar.clear();
    const frame = TEAM_COLOR[(this.seat % 2) as 0 | 1];
    g.fillStyle(0x000000, 0.4).fillRoundedRect(-30, -26, 64, 64, 10);
    g.fillStyle(frame, 1).fillRoundedRect(-32, -32, 64, 64, 10);
    g.fillStyle(0x1a1410, 1).fillRoundedRect(-27, -27, 54, 54, 7);
    if (this.identity.isBot) this.bot(g, frame);
    else this.human(g);
  }

  /** A seat that left the hand: badge dimmed and a small "Correu" label above the avatar. */
  setFolded(folded: boolean): void {
    this.container.setAlpha(folded ? FOLDED_ALPHA : 1);
    this.foldedLabel.setVisible(folded);
  }

  private human(g: Phaser.GameObjects.Graphics): void {
    g.fillStyle(0x3f6fb5, 1).fillEllipse(0, 28, 44, 30); // shoulders
    g.fillStyle(0xe8b48a, 1).fillCircle(0, -2, 15); // face
    g.fillStyle(0xd9a441, 1).fillEllipse(0, -13, 40, 9).fillEllipse(0, -18, 22, 14); // straw hat
    g.fillStyle(0x2a1a10, 1).fillCircle(-5, -1, 2).fillCircle(5, -1, 2);
    g.lineStyle(2, 0x2a1a10, 1).beginPath().arc(0, 4, 6, 0.2, Math.PI - 0.2).strokePath();
  }

  private bot(g: Phaser.GameObjects.Graphics, color: number): void {
    g.lineStyle(2, color, 1).lineBetween(0, -22, 0, -12);
    g.fillStyle(color, 1).fillCircle(0, -23, 3);
    g.fillStyle(0xcfd6dd, 1).fillRoundedRect(-17, -12, 34, 30, 7); // head
    g.fillStyle(0x1a1410, 1).fillCircle(-7, 0, 4).fillCircle(7, 0, 4);
    g.fillStyle(color, 1).fillCircle(-7, 0, 2).fillCircle(7, 0, 2);
    g.fillStyle(0x7d8791, 1).fillRect(-8, 10, 16, 3);
  }
}
