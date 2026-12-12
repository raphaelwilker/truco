import Phaser from 'phaser';
import { FELT, STAGE } from '../layout';
import { FONT } from './text';

/** Wooden floor, green felt with a darker rounded rim and shadow, and the TRUCO wordmark. */
export class TableBackground {
  constructor(scene: Phaser.Scene) {
    this.wood(scene);
    this.felt(scene);
    this.wordmark(scene);
  }

  private wood(scene: Phaser.Scene): void {
    const g = scene.add.graphics();
    g.fillStyle(0x2c1b10, 1).fillRect(0, 0, STAGE.width, STAGE.height);
    const plank = 64;
    let seed = 7;
    const rnd = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let x = 0, i = 0; x < STAGE.width; x += plank, i++) {
      g.fillStyle(i % 2 ? 0x35210f : 0x3d2713, 1).fillRect(x, 0, plank, STAGE.height);
      g.lineStyle(1, 0x1a0f07, 0.9).lineBetween(x, 0, x, STAGE.height);
      for (let k = 0; k < 7; k++) {
        const gx = x + 6 + rnd() * (plank - 12);
        g.lineStyle(1, 0x24160a, 0.55).lineBetween(gx, rnd() * 200, gx + rnd() * 6 - 3, 260 + rnd() * 460);
      }
      for (let k = 0; k < 3; k++) {
        const y = rnd() * STAGE.height;
        g.fillStyle(0x1f1208, 0.6).fillEllipse(x + 12 + rnd() * 40, y, 10, 4);
      }
    }
    // vignette: darker edges
    for (let i = 0; i < 6; i++) {
      g.lineStyle(14, 0x000000, 0.06).strokeRect(i * 7, i * 7, STAGE.width - i * 14, STAGE.height - i * 14);
    }
  }

  private felt(scene: Phaser.Scene): void {
    const { x, y, width: w, height: h } = FELT;
    const g = scene.add.graphics();
    g.fillStyle(0x000000, 0.35).fillRoundedRect(x - 6, y + 10, w + 12, h + 12, 44);
    g.fillStyle(0x0b3320, 1).fillRoundedRect(x - 18, y - 18, w + 36, h + 36, 40);
    g.lineStyle(3, 0x05200f, 1).strokeRoundedRect(x - 18, y - 18, w + 36, h + 36, 40);
    g.fillStyle(0x1d6b3a, 1).fillRoundedRect(x, y, w, h, 26);
    g.lineStyle(2, 0x145229, 1).strokeRoundedRect(x, y, w, h, 26);
    // faint watermark: two overlapping rings in the centre of the felt
    const cx = x + w / 2;
    const cy = y + h / 2;
    g.lineStyle(14, 0x226e40, 0.45).strokeCircle(cx - 40, cy, 70).strokeCircle(cx + 40, cy, 70);
    g.lineStyle(2, 0x2f8250, 0.35).strokeRoundedRect(x + 14, y + 14, w - 28, h - 28, 18);
  }

  private wordmark(scene: Phaser.Scene): void {
    const g = scene.add.graphics();
    g.fillStyle(0xf2b632, 1).fillRoundedRect(28, 22, 46, 46, 10);
    g.fillStyle(0x2c1b10, 1).fillCircle(51, 40, 10).fillTriangle(51, 40, 41, 58, 61, 58);
    g.fillStyle(0xf2b632, 1).fillCircle(51, 40, 4);
    const t = scene.add
      .text(88, 46, 'TRUCO', { fontFamily: FONT, fontSize: '44px', color: '#f7f1df', fontStyle: 'bold italic' })
      .setOrigin(0, 0.5)
      .setResolution(2);
    t.setStroke('#1a0f07', 5);
  }
}
