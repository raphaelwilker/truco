import Phaser from 'phaser';
import type { Team } from '@truco/engine';
import { CHAT_ICON, STAGE } from '../layout';
import { isFastMode, newMatchSeed } from '../session';
import { displayScore } from '../ui/score';
import { TEAM_COLOR } from '../ui/Hud';
import { TableBackground } from '../ui/TableBackground';
import { bigButton } from '../ui/bigButton';
import { makeText } from '../ui/text';
import { ChatButton } from '../ui/ChatButton';
import { LOCAL_SEATS, victoryText } from '../ui/seatNames';
import type { NetworkSession } from '../network/NetworkSession';
import { exposeSessionHooks, isCreator, leaveToMenu, startOnlineTable, untilShutdown, watchConnection } from './online';
import { devCount, devExpose, markScene } from '../devHooks';

/** Online: how long the result shows at least before a rematch already dealt takes over. */
const MIN_RESULT_MS = 2500;

export interface EndData {
  /** Screen team (0 = the viewer's). */
  winner: Team;
  scores: [number, number];
  /** Seat names in screen order; the local match's when absent. */
  names?: string[];
  /** Online: the session holding the seat (rematch, leave). Absent for the local match. */
  session?: NetworkSession;
}

export class EndScene extends Phaser.Scene {
  constructor() {
    super('End');
  }

  create(data: EndData): void {
    markScene('End');
    devCount('__trucoEndCount');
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
    if (data.session) this.online(data.session);
    else bigButton(this, cx, 540, 'Jogar de novo', () => this.scene.start('Table', { mode: 'local', seed: newMatchSeed() }));
  }

  /** Same room again: only the creator restarts it; everyone may leave. The table reopens when the new match deals. */
  private online(session: NetworkSession): void {
    const cx = STAGE.width / 2;
    let leaving = false;
    let controls: Phaser.GameObjects.GameObject[] = [];
    const status = makeText(this, cx, 685, '', 18, '#ffb4a8');
    new ChatButton(this, CHAT_ICON.x, CHAT_ICON.y, session);
    // The result stays up a moment even when the rematch has already been dealt (a slower player's table).
    const shownUntil = this.time.now + (isFastMode() ? 0 : MIN_RESULT_MS);
    const toTable = (): void => {
      if (leaving || !session.hasRunningMatchUpdate) return;
      leaving = true;
      const wait = shownUntil - this.time.now;
      if (wait > 0) this.time.delayedCall(wait, () => startOnlineTable(this, session));
      else startOnlineTable(this, session);
    };
    const rematch = async (): Promise<void> => {
      status.setText('');
      const ack = await session.rematch();
      if (!ack.ok && !leaving) status.setText(ack.reason);
    };
    const render = (): void => {
      for (const o of controls) o.destroy();
      devExpose('__trucoEnd', { creator: isCreator(session) });
      controls = isCreator(session)
        ? [bigButton(this, cx, 540, 'Jogar de novo', () => void rematch())]
        : [makeText(this, cx, 540, 'Aguardando o criador…', 28, '#f7f1df')];
    };
    bigButton(this, cx, 630, 'Sair da sala', () => {
      if (leaving) return;
      leaving = true;
      leaveToMenu(this, session);
    }, { width: 240, height: 54, fontSize: 24 });
    render();
    untilShutdown(this, session.onRoomState(render), session.onUpdate(toTable));
    watchConnection(this, session);
    exposeSessionHooks(session);
    toTable(); // the creator may have restarted while this player's table was still closing
  }
}
