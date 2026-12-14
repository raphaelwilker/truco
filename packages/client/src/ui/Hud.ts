import Phaser from 'phaser';
import type { PlayerView, Team, TrickResult } from '@truco/engine';
import { PANEL } from '../layout';
import { pontoLabel } from './stakeLabel';
import { displayScore } from './score';
import { HelpPanel } from './HelpPanel';
import { applySoundSetting } from './sfx';
import { isSoundOn, toggleSound } from './SoundToggle';
import { makeText } from './text';
import type { NetworkSession } from '../network/NetworkSession';
import { ChatButton } from './ChatButton';

export const TEAM_COLOR: Record<Team, number> = { 0: 0xd8322f, 1: 0x2f6fe0 };

/** Right-hand panel: Rodada markers, Valendo stake and Total score; plus the top-right icons. */
export class Hud {
  private readonly markers: Phaser.GameObjects.Graphics;
  private readonly stake: Phaser.GameObjects.Text;
  private readonly ponto: Phaser.GameObjects.Text;
  private readonly scores: [Phaser.GameObjects.Text, Phaser.GameObjects.Text];
  private readonly cx = PANEL.x + PANEL.width / 2;
  readonly help: HelpPanel;
  /** Online only: the active chat button (null in the local match, where chat is off). */
  readonly chat: ChatButton | null = null;

  /** `session`: the online seat's session (chat on), or null for the local match (chat off, with a tip). */
  constructor(
    private readonly scene: Phaser.Scene,
    session: NetworkSession | null = null,
  ) {
    const { x, y, width: w, height: h } = PANEL;
    const cx = this.cx;
    const g = scene.add.graphics();
    g.fillStyle(0x000000, 0.35).fillRoundedRect(x + 3, y + 6, w, h, 18);
    g.fillStyle(0x1b120b, 0.94).fillRoundedRect(x, y, w, h, 18);
    g.lineStyle(2, 0x4a3320, 1).strokeRoundedRect(x, y, w, h, 18);
    makeText(scene, cx, y + 34, 'Rodada', 22, '#f7f1df');
    this.markers = scene.add.graphics();
    makeText(scene, cx, y + 142, 'Valendo', 22, '#f7f1df');
    this.stake = makeText(scene, cx, y + 205, '1', 80, '#ffffff');
    this.ponto = makeText(scene, cx, y + 262, 'ponto', 15, '#c9b89f');
    makeText(scene, cx, y + 322, 'Total', 22, '#f7f1df');
    const box = (i: Team, by: number): Phaser.GameObjects.Text => {
      g.fillStyle(TEAM_COLOR[i], 1).fillRoundedRect(cx - 66, by - 16, 132, 32, 8);
      g.lineStyle(2, 0xffffff, 0.35).strokeRoundedRect(cx - 66, by - 16, 132, 32, 8);
      return makeText(scene, cx, by, '0 Pontos', 17, '#ffffff');
    };
    this.scores = [box(0, y + 366), box(1, y + 406)];
    this.help = new HelpPanel(scene);
    if (session) {
      this.icons(false);
      this.chat = new ChatButton(scene, 1234, 46, session);
    } else this.icons(true);
  }

  update(view: Pick<PlayerView, 'trickResults' | 'stake' | 'scores'>): void {
    this.drawMarkers(view.trickResults);
    this.stake.setText(String(view.stake));
    this.ponto.setText(pontoLabel(view.stake));
    this.scores[0].setText(`${displayScore(view.scores[0])} Pontos`);
    this.scores[1].setText(`${displayScore(view.scores[1])} Pontos`);
  }

  /** Debug/tests: the texts currently shown in the Total boxes. */
  scoreTexts(): string[] {
    return this.scores.map((t) => t.text);
  }

  /** Brief pop of a team's score box (fire-and-forget). */
  pulse(team: Team, duration: number): void {
    if (duration <= 0) return;
    this.scene.tweens.add({ targets: this.scores[team], scale: 1.3, yoyo: true, duration, ease: 'Sine.easeOut' });
  }

  private drawMarkers(results: TrickResult[]): void {
    const g = this.markers.clear();
    const y = PANEL.y + 80;
    for (let i = 0; i < 3; i++) {
      const x = this.cx + (i - 1) * 46;
      const r = results[i];
      g.fillStyle(0x000000, 0.5).fillCircle(x, y, 17);
      if (r === undefined) {
        g.lineStyle(2, 0x3a2a1c, 1).strokeCircle(x, y, 17);
      } else if (r === null) {
        g.fillStyle(0x9aa0a6, 1).fillCircle(x, y, 14);
      } else {
        g.fillStyle(TEAM_COLOR[r], 1).fillCircle(x, y, 14);
      }
    }
  }

  /** Sound, help and (with `inactiveChat`, the local match) the disabled chat icon; online, `ChatButton` draws the chat. */
  private icons(inactiveChat: boolean): void {
    const y = 46;
    const xs = [1138, 1186, 1234];
    const g = this.scene.add.graphics();
    (inactiveChat ? xs : xs.slice(0, 2)).forEach((x, i) => {
      g.fillStyle(0x000000, 0.4).fillCircle(x + 1, y + 3, 19);
      g.fillStyle(i === 2 ? 0x4a4038 : 0xf0ece2, 1).fillCircle(x, y, 19);
    });
    const dark = 0x2c1b10;
    // sound: speaker + waves
    g.fillStyle(dark, 1).fillRect(xs[0]! - 9, y - 4, 5, 8).fillTriangle(xs[0]! - 4, y - 4, xs[0]! + 4, y - 10, xs[0]! + 4, y + 10);
    g.fillTriangle(xs[0]! - 4, y + 4, xs[0]! - 4, y - 4, xs[0]! + 4, y + 10);
    g.lineStyle(2, dark, 1).beginPath().arc(xs[0]! + 4, y, 7, -0.9, 0.9).strokePath();
    // help: "?"
    makeText(this.scene, xs[1]!, y + 1, '?', 26, '#2c1b10');
    // chat (inactive in the local match): bubble
    if (inactiveChat) {
      g.fillStyle(0x8f857a, 1).fillRoundedRect(xs[2]! - 11, y - 9, 22, 15, 5).fillTriangle(xs[2]! - 5, y + 5, xs[2]! - 2, y + 5, xs[2]! - 7, y + 11);
    }
    this.behaviours(xs, y, inactiveChat);
  }

  /** Click targets: sound toggles the global flag, help opens the panel; a disabled chat gets a tooltip. */
  private behaviours(xs: number[], y: number, inactiveChat: boolean): void {
    const s = this.scene;
    const slash = s.add.graphics();
    const drawSlash = (): void => {
      slash.clear();
      if (isSoundOn()) return;
      slash.lineStyle(7, 0xf0ece2, 1).lineBetween(xs[0]! - 11, y + 11, xs[0]! + 11, y - 11);
      slash.lineStyle(3, 0xd8322f, 1).lineBetween(xs[0]! - 11, y + 11, xs[0]! + 11, y - 11);
    };
    drawSlash();
    const zone = (x: number, cursor: string): Phaser.GameObjects.Zone => {
      const z = s.add.zone(x, y, 44, 44).setInteractive({ useHandCursor: cursor === 'pointer' });
      return z;
    };
    zone(xs[0]!, 'pointer').on('pointerdown', () => {
      toggleSound();
      applySoundSetting(s);
      drawSlash();
    });
    zone(xs[1]!, 'pointer').on('pointerdown', () => this.help.toggle());
    if (!inactiveChat) return;
    const tip = makeText(s, xs[2]! + 28, y + 36, 'disponível no multiplayer', 14, '#f7f1df', {
      backgroundColor: '#000000cc',
      padding: { x: 8, y: 4 },
    })
      .setOrigin(1, 0.5)
      .setDepth(250)
      .setVisible(false);
    const chat = zone(xs[2]!, 'default');
    chat.on('pointerover', () => tip.setVisible(true));
    chat.on('pointerout', () => tip.setVisible(false));
  }
}
