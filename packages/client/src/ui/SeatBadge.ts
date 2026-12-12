import Phaser from 'phaser';
import type { Seat } from '@truco/engine';
import { TEAM_COLOR } from './Hud';
import { makeText } from './text';

export const SEAT_NAMES: Record<Seat, string> = { 0: 'Juca', 1: 'Bot 2', 2: 'Bot 3', 3: 'Bot 4' };

/** Avatar tile (drawn with shapes) plus the seat's name. */
export class SeatBadge {
  readonly container: Phaser.GameObjects.Container;

  constructor(scene: Phaser.Scene, readonly seat: Seat, x: number, y: number) {
    const g = scene.add.graphics();
    const frame = TEAM_COLOR[(seat % 2) as 0 | 1];
    g.fillStyle(0x000000, 0.4).fillRoundedRect(-30, -26, 64, 64, 10);
    g.fillStyle(frame, 1).fillRoundedRect(-32, -32, 64, 64, 10);
    g.fillStyle(0x1a1410, 1).fillRoundedRect(-27, -27, 54, 54, 7);
    if (seat === 0) this.human(g);
    else this.bot(g, frame);
    const name = makeText(scene, 0, 44, SEAT_NAMES[seat], 16, '#f7f1df');
    name.setStroke('#120a05', 4);
    this.container = scene.add.container(x, y, [g, name]);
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
