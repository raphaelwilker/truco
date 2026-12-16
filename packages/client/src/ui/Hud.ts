import Phaser from 'phaser';
import type { PlayerView, Team, TrickResult } from '@truco/engine';
import { CHAT_ICON, DEPTH, PANEL } from '../layout';
import { pontoLabel } from './stakeLabel';
import { displayScore } from './score';
import { HelpPanel } from './HelpPanel';
import { applySoundSetting } from './sfx';
import { isSoundOn, toggleSound } from './SoundToggle';
import { makeText } from './text';
import type { NetworkSession } from '../network/NetworkSession';
import { ChatButton, drawChatIcon } from './ChatButton';

export const TEAM_COLOR: Record<Team, number> = { 0: 0xd8322f, 1: 0x2f6fe0 };

/** Right-hand panel: Rodada markers, Valendo stake and Total score; plus the top-right icons. */
export class Hud {
  private readonly markers: Phaser.GameObjects.Graphics;
  private readonly stake: Phaser.GameObjects.Text;
  private readonly ponto: Phaser.GameObjects.Text;
  private readonly scores: [Phaser.GameObjects.Text, Phaser.GameObjects.Text];
  private readonly cx = PANEL.x + PANEL.width / 2;
  readonly help: HelpPanel;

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
    this.soundAndHelpIcons();
    if (session) new ChatButton(scene, CHAT_ICON.x, CHAT_ICON.y, session);
    else this.inactiveChatIcon();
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

  /** Sound (toggles the global flag; a red slash when off) and help (opens the panel), left of the chat icon. */
  private soundAndHelpIcons(): void {
    const s = this.scene;
    const y = CHAT_ICON.y;
    const [sound, help] = [CHAT_ICON.x - 96, CHAT_ICON.x - 48];
    const g = s.add.graphics();
    for (const x of [sound, help]) {
      g.fillStyle(0x000000, 0.4).fillCircle(x + 1, y + 3, 19);
      g.fillStyle(0xf0ece2, 1).fillCircle(x, y, 19);
    }
    const dark = 0x2c1b10;
    // sound: speaker + waves
    g.fillStyle(dark, 1).fillRect(sound - 9, y - 4, 5, 8).fillTriangle(sound - 4, y - 4, sound + 4, y - 10, sound + 4, y + 10);
    g.fillTriangle(sound - 4, y + 4, sound - 4, y - 4, sound + 4, y + 10);
    g.lineStyle(2, dark, 1).beginPath().arc(sound + 4, y, 7, -0.9, 0.9).strokePath();
    // help: "?"
    makeText(s, help, y + 1, '?', 26, '#2c1b10');
    const slash = s.add.graphics();
    const drawSlash = (): void => {
      slash.clear();
      if (isSoundOn()) return;
      slash.lineStyle(7, 0xf0ece2, 1).lineBetween(sound - 11, y + 11, sound + 11, y - 11);
      slash.lineStyle(3, 0xd8322f, 1).lineBetween(sound - 11, y + 11, sound + 11, y - 11);
    };
    drawSlash();
    iconZone(s, sound, y, true).on('pointerdown', () => {
      toggleSound();
      applySoundSetting(s);
      drawSlash();
    });
    iconZone(s, help, y, true).on('pointerdown', () => this.help.toggle());
  }

  /** Local match: the chat icon greyed out, with a "disponível no multiplayer" tooltip on hover. */
  private inactiveChatIcon(): void {
    const s = this.scene;
    const { x, y } = CHAT_ICON;
    drawChatIcon(s.add.graphics(), x, y, false);
    const tip = makeText(s, x + 28, y + 36, 'disponível no multiplayer', 14, '#f7f1df', {
      backgroundColor: '#000000cc',
      padding: { x: 8, y: 4 },
    })
      .setOrigin(1, 0.5)
      .setDepth(DEPTH.chatButton)
      .setVisible(false);
    const chat = iconZone(s, x, y, false);
    chat.on('pointerover', () => tip.setVisible(true));
    chat.on('pointerout', () => tip.setVisible(false));
  }
}

/** Click target over a top-right icon. */
function iconZone(scene: Phaser.Scene, x: number, y: number, active: boolean): Phaser.GameObjects.Zone {
  return scene.add.zone(x, y, 44, 44).setInteractive({ useHandCursor: active });
}
