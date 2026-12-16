import Phaser from 'phaser';
import { CHAT_ICON, STAGE } from '../layout';
import type { NetworkSession } from '../network/NetworkSession';
import { TEAM_COLOR } from '../ui/Hud';
import { lobbySeatLine } from '../ui/seatNames';
import { TableBackground } from '../ui/TableBackground';
import { bigButton } from '../ui/bigButton';
import { makeText } from '../ui/text';
import { ChatButton } from '../ui/ChatButton';
import { exposeSessionHooks, isCreator, leaveToMenu, startOnlineTable, untilShutdown, watchConnection, type OnlineSceneData } from './online';
import { devExpose, markScene } from '../devHooks';

const ROW_Y = [300, 362, 424, 486] as const;
const ROW = { x: 640, w: 620, h: 52 } as const;

/** Waiting room: the code to share, the four seats, and "Iniciar" for the creator. Opens the table on the first update. */
export class LobbyScene extends Phaser.Scene {
  private session!: NetworkSession;
  private dynamic: Phaser.GameObjects.GameObject[] = [];
  private exiting = false;
  private starting = false;
  private statusText!: Phaser.GameObjects.Text;

  constructor() {
    super('Lobby');
  }

  create(data: OnlineSceneData): void {
    this.session = data.session;
    this.dynamic = [];
    this.exiting = false;
    this.starting = false;
    markScene('Lobby');
    new TableBackground(this);
    this.add.rectangle(STAGE.width / 2, STAGE.height / 2, STAGE.width, STAGE.height, 0x000000, 0.6);
    const cx = STAGE.width / 2;
    makeText(this, cx, 70, 'Código da sala', 22, '#c9b89f');
    makeText(this, cx, 150, this.session.code ?? '----', 110, '#ffd24a', { letterSpacing: 18, padding: { x: 24, y: 6 } }).setStroke('#1a0f07', 10);
    makeText(this, cx, 230, 'Passe o código para quem vai jogar com você', 18, '#c9b89f');
    this.statusText = makeText(this, cx, 680, '', 18, '#ffb4a8');
    bigButton(this, 1130, 660, 'Sair', () => this.leave(), { width: 160, height: 54, fontSize: 24 });
    new ChatButton(this, CHAT_ICON.x, CHAT_ICON.y, this.session);

    untilShutdown(
      this,
      this.session.onRoomState(() => this.render()),
      this.session.onUpdate(() => this.openTable()),
    );
    watchConnection(this, this.session);
    exposeSessionHooks(this.session);
    this.render();
    // The match may have started already (a rejoin, or the first update arrived while this scene was opening).
    if (this.session.hasUnclaimedUpdates) this.openTable();
  }

  private openTable(): void {
    if (this.exiting) return;
    this.exiting = true;
    startOnlineTable(this, this.session);
  }

  private leave(): void {
    if (this.exiting) return;
    this.exiting = true;
    leaveToMenu(this, this.session);
  }

  private async start(): Promise<void> {
    if (this.starting) return;
    this.starting = true;
    this.statusText.setText('Iniciando…');
    const ack = await this.session.startMatch();
    this.starting = false;
    if (!ack.ok && this.scene.isActive()) this.statusText.setText(ack.reason);
  }

  /** Redraws the seat list and the creator's controls from the latest room state. */
  private render(): void {
    for (const o of this.dynamic) o.destroy();
    this.dynamic = [];
    const room = this.session.lastRoom;
    if (!room) return;
    const cx = STAGE.width / 2;
    const g = this.add.graphics();
    this.dynamic.push(g);
    room.seats.forEach((_, i) => {
      const y = ROW_Y[i] ?? 0;
      const line = lobbySeatLine(room, i);
      g.fillStyle(0x1b120b, 0.92).fillRoundedRect(ROW.x - ROW.w / 2, y - ROW.h / 2, ROW.w, ROW.h, 12);
      g.fillStyle(TEAM_COLOR[(i % 2) as 0 | 1], 1).fillRoundedRect(ROW.x - ROW.w / 2, y - ROW.h / 2, 12, ROW.h, { tl: 12, bl: 12, tr: 0, br: 0 });
      this.dynamic.push(
        makeText(this, ROW.x - ROW.w / 2 + 70, y, `Assento ${i + 1}`, 17, '#c9b89f'),
        makeText(this, ROW.x - 20, y, line.name, 24, line.empty ? '#7d6f5e' : '#f7f1df', { fontStyle: line.empty ? 'italic' : 'bold' }),
        makeText(this, ROW.x + ROW.w / 2 - 90, y, line.tags.join(' · '), 15, line.tags.includes('offline') ? '#ffb4a8' : '#ffd24a'),
      );
    });
    this.dynamic.push(makeText(this, cx, 525, 'Assentos 1 e 3 jogam contra 2 e 4', 15, '#a8987f'));
    if (room.phase !== 'lobby') {
      this.dynamic.push(makeText(this, cx, 600, 'Voltando para a mesa…', 26, '#f7f1df'));
    } else if (isCreator(this.session)) {
      this.dynamic.push(
        bigButton(this, cx, 595, 'Iniciar', () => void this.start(), { width: 260, height: 66, fontSize: 30 }),
        makeText(this, cx, 645, 'vagas vazias viram bots', 16, '#c9b89f'),
      );
    } else {
      this.dynamic.push(makeText(this, cx, 600, 'Aguardando o criador iniciar…', 24, '#f7f1df'));
    }
    devExpose('__trucoLobby', {
      code: room.code,
      seats: room.seats.map((_, i) => lobbySeatLine(room, i)),
      creator: isCreator(this.session),
    });
  }
}
