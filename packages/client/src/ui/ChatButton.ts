import Phaser from 'phaser';
import type { NetworkSession } from '../network/NetworkSession';
import { untilShutdown } from '../scenes/online';
import { devExpose } from '../devHooks';
import { badgeLabel } from './badgeLabel';
import { ChatPanel } from './ChatPanel';
import { makeText } from './text';

/** Unread badge red (the team-0 red). */
const BADGE_RED = 0xd8322f;
const DEPTH = 250;

/** Draws the chat icon (light circle with a speech bubble) as the HUD does, centred at (x, y), in `g`. */
export function drawChatIcon(g: Phaser.GameObjects.Graphics, x: number, y: number, active: boolean): void {
  g.fillStyle(0x000000, 0.4).fillCircle(x + 1, y + 3, 19);
  g.fillStyle(active ? 0xf0ece2 : 0x4a4038, 1).fillCircle(x, y, 19);
  g.fillStyle(active ? 0x2c1b10 : 0x8f857a, 1)
    .fillRoundedRect(x - 11, y - 9, 22, 15, 5)
    .fillTriangle(x - 5, y + 5, x - 2, y + 5, x - 7, y + 11);
}

/** Online chat button: the bubble icon with a red unread badge; a click opens or closes the chat. */
export class ChatButton {
  readonly panel: ChatPanel;
  private readonly objects: Phaser.GameObjects.GameObject[];
  private readonly badge: Phaser.GameObjects.Graphics;
  private readonly badgeText: Phaser.GameObjects.Text;
  private readonly off: () => void;
  private destroyed = false;

  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    private readonly session: NetworkSession,
  ) {
    const icon = scene.add.graphics().setDepth(DEPTH);
    drawChatIcon(icon, x, y, true);
    const zone = scene.add.zone(x, y, 44, 44).setInteractive({ useHandCursor: true }).setDepth(DEPTH);
    this.panel = new ChatPanel(scene, session);
    zone.on('pointerdown', () => this.panel.toggle());
    const bx = x + 15;
    const by = y - 15;
    this.badge = scene.add.graphics({ x: bx, y: by }).setDepth(DEPTH + 1);
    this.badge.fillStyle(0x000000, 0.35).fillCircle(1, 2, 12);
    this.badge.fillStyle(BADGE_RED, 1).fillCircle(0, 0, 12);
    this.badge.lineStyle(2, 0xffffff, 0.9).strokeCircle(0, 0, 12);
    this.badgeText = makeText(scene, bx, by, '', 13, '#ffffff').setDepth(DEPTH + 2);
    this.objects = [icon, zone, this.badge, this.badgeText];
    this.off = session.chat.onChange(() => this.render());
    untilShutdown(scene, () => this.destroy());
    this.render();
    devExpose('__trucoChat', {
      badge: () => this.badgeShown,
      open: () => this.panel.isOpen,
      lines: () => this.panel.lines(),
      toggle: () => this.panel.toggle(),
      state: () => ({ unread: session.chat.unread, open: session.chat.open, messages: session.chat.messages.length }),
    });
  }

  /** The badge text on screen ('' when hidden); for the browser checks. */
  get badgeShown(): string {
    return this.badgeText.visible ? this.badgeText.text : '';
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.off();
    this.panel.destroy();
    for (const o of this.objects) o.destroy();
  }

  private render(): void {
    if (this.destroyed) return;
    const label = badgeLabel(this.session.chat.unread);
    this.badge.setVisible(label !== '');
    this.badgeText.setText(label).setVisible(label !== '');
  }
}
