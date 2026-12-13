import Phaser from 'phaser';
import type { Team } from '@truco/engine';
import { STAGE } from '../layout';
import { newMatchSeed } from '../session';
import { displayScore } from '../ui/score';
import { TEAM_COLOR } from '../ui/Hud';
import { TableBackground } from '../ui/TableBackground';
import { bigButton } from '../ui/bigButton';
import { makeText } from '../ui/text';
import { LOCAL_SEATS, victoryText } from '../ui/seatNames';

export interface EndData {
  /** Screen team (0 = the viewer's). */
  winner: Team;
  scores: [number, number];
  /** Seat names in screen order; the local match's when absent. */
  names?: string[];
}

export class EndScene extends Phaser.Scene {
  constructor() {
    super('End');
  }

  create(data: EndData): void {
    if (import.meta.env.DEV) (window as unknown as { __trucoScene: string }).__trucoScene = 'End';
    const won = data.winner === 0; // the viewer is always screen team 0
    const cx = STAGE.width / 2;
    new TableBackground(this);
    this.add.rectangle(cx, STAGE.height / 2, STAGE.width, STAGE.height, 0x000000, 0.6);
    makeText(this, cx, 200, won ? 'VITÓRIA!' : 'DERROTA', 120, won ? '#ffd24a' : '#e8efe6').setStroke(won ? '#3a1608' : '#10161a', 10);
    makeText(this, cx, 300, victoryText(data.winner, data.names ?? LOCAL_SEATS.names), 24, '#c9b89f');
    const g = this.add.graphics();
    for (const t of [0, 1] as const) {
      const x = cx + (t === 0 ? -150 : 150);
      g.fillStyle(TEAM_COLOR[t], 1).fillRoundedRect(x - 110, 350, 220, 80, 14);
      g.lineStyle(2, 0xffffff, 0.4).strokeRoundedRect(x - 110, 350, 220, 80, 14);
      makeText(this, x, 372, t === 0 ? 'Nós' : 'Eles', 20, '#ffffff');
      makeText(this, x, 406, String(displayScore(data.scores[t])), 38, '#ffffff');
    }
    makeText(this, cx, 390, 'x', 30, '#c9b89f');
    bigButton(this, cx, 540, 'Jogar de novo', () => this.scene.start('Table', { mode: 'local', seed: newMatchSeed() }));
  }
}
