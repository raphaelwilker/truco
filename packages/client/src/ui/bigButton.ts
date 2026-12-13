import Phaser from 'phaser';
import { makeText } from './text';

/** Large rounded call-to-action button used by the menu and end scenes. */
export function bigButton(
  scene: Phaser.Scene,
  x: number,
  y: number,
  label: string,
  onClick: () => void,
  opts: { width?: number; height?: number; fontSize?: number } = {},
): Phaser.GameObjects.Container {
  const w = opts.width ?? 280;
  const h = opts.height ?? 76;
  const g = scene.add.graphics();
  g.fillStyle(0x000000, 0.45).fillRoundedRect(-w / 2 + 3, -h / 2 + 7, w, h, 18);
  g.fillStyle(0xe39a1c, 1).fillRoundedRect(-w / 2, -h / 2, w, h, 18);
  g.lineStyle(3, 0xf2d27a, 1).strokeRoundedRect(-w / 2, -h / 2, w, h, 18);
  g.fillStyle(0xffffff, 0.15).fillRoundedRect(-w / 2 + 8, -h / 2 + 6, w - 16, Math.round(h * 0.29), 12);
  const t = makeText(scene, 0, 0, label, opts.fontSize ?? 34, '#ffffff').setStroke('#5a2a08', 5);
  const b = scene.add.container(x, y, [g, t]).setSize(w, h);
  b.setInteractive({ useHandCursor: true });
  b.on('pointerdown', onClick);
  b.on('pointerover', () => b.setScale(1.05));
  b.on('pointerout', () => b.setScale(1));
  return b;
}
