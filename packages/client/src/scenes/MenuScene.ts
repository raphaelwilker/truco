import Phaser from 'phaser';
import { STAGE } from '../layout';
import { newMatchSeed } from '../session';
import { NetworkSession, type JoinResult } from '../network/NetworkSession';
import { MAX_NAME_LENGTH, loadPlayerName, savePlayerName } from '../network/playerName';
import { normalizeRoomCode } from '../network/roomCode';
import { loadSession } from '../network/storedSession';
import { TableBackground } from '../ui/TableBackground';
import { bigButton } from '../ui/bigButton';
import { makeText } from '../ui/text';
import { textInput } from '../ui/textInput';
import { startOnlineTable } from './online';

export interface MenuData {
  /** Shown once, e.g. why the online room was left. */
  notice?: string;
  /** Prefills the room code field (after a lobby drop). */
  code?: string;
}

const NO_SERVER = 'Não foi possível conectar ao servidor. Tente de novo em instantes.';
const SMALL = { width: 250, height: 60, fontSize: 24 } as const;

export class MenuScene extends Phaser.Scene {
  private noticeText!: Phaser.GameObjects.Text;
  private nameInput!: HTMLInputElement;
  private codeInput!: HTMLInputElement;
  /** A room request is in flight: further clicks are ignored. */
  private busy = false;

  constructor() {
    super('Menu');
  }

  create(data?: MenuData): void {
    this.busy = false;
    if (import.meta.env.DEV) (window as unknown as { __trucoScene: string }).__trucoScene = 'Menu';
    new TableBackground(this);
    this.add.rectangle(STAGE.width / 2, STAGE.height / 2, STAGE.width, STAGE.height, 0x000000, 0.55);
    const cx = STAGE.width / 2;
    makeText(this, cx, 160, 'TRUCO', 150, '#f7f1df', { fontStyle: 'bold italic', padding: { x: 20, y: 10 } }).setStroke('#1a0f07', 12);
    makeText(this, cx, 268, 'Você e o Bot 3 contra o Bot 2 e o Bot 4', 20, '#c9b89f');
    this.noticeText = makeText(this, cx, 372, data?.notice ?? '', 19, '#ffb4a8', { wordWrap: { width: 900 }, align: 'center' });
    bigButton(this, cx, 450, 'Jogar', () => this.scene.start('Table', { mode: 'local', seed: newMatchSeed() }));

    // Online: a private room with friends.
    makeText(this, 470, 545, 'Seu nome', 20, '#c9b89f');
    this.nameInput = textInput(this, 660, 545, { width: 240, maxLength: MAX_NAME_LENGTH, placeholder: 'Jogador', value: loadPlayerName(), id: 'truco-name' });
    this.nameInput.addEventListener('input', () => savePlayerName(this.nameInput.value));
    bigButton(this, 395, 622, 'Criar sala', () => void this.createRoom(), SMALL);
    this.codeInput = textInput(this, 640, 622, { width: 150, maxLength: 4, placeholder: 'CÓDIGO', upperCase: true, id: 'truco-code', value: data?.code ?? '' });
    this.codeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') void this.joinRoom();
    });
    bigButton(this, 885, 622, 'Entrar na sala', () => void this.joinRoom(), SMALL);
    if (import.meta.env.DEV) {
      (window as unknown as { __trucoMenu: unknown }).__trucoMenu = { notice: () => this.noticeText.text, resume: loadSession() !== null };
    }
    const stored = loadSession();
    if (stored) {
      bigButton(this, cx, 692, `Voltar para a sala ${stored.code}`, () => void this.resume(), { width: 380, height: 46, fontSize: 21 });
    }
  }

  private get name(): string {
    return this.nameInput.value.trim().slice(0, MAX_NAME_LENGTH);
  }

  private notice(text: string): void {
    this.noticeText.setText(text);
  }

  /** Connects a fresh session; null (with the notice shown) when the server cannot be reached. */
  private async connect(): Promise<NetworkSession | null> {
    const session = new NetworkSession();
    try {
      await session.connect();
      return session;
    } catch {
      this.notice(NO_SERVER);
      return null;
    }
  }

  /** Runs one room request at a time, with a "Conectando…" notice. */
  private async run(task: () => Promise<void>): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.notice('Conectando…');
    try {
      await task();
    } finally {
      this.busy = false;
    }
  }

  private createRoom(): Promise<void> {
    return this.enterRoom((session) => session.createRoom(this.name));
  }

  private joinRoom(): Promise<void> {
    const code = normalizeRoomCode(this.codeInput.value);
    if (code === '') {
      this.notice('Digite o código da sala.');
      return Promise.resolve();
    }
    return this.enterRoom((session) => session.joinRoom(code, this.name));
  }

  /** Creating or joining: remember the name, connect, send the request, and open the lobby (or show why not). */
  private enterRoom(request: (session: NetworkSession) => Promise<JoinResult>): Promise<void> {
    return this.run(async () => {
      savePlayerName(this.nameInput.value);
      const session = await this.connect();
      if (!session) return;
      const ack = await request(session);
      if (!ack.ok) {
        session.close();
        return this.notice(ack.reason);
      }
      this.scene.start('Lobby', { session });
    });
  }

  /** "Voltar para a sala": rejoin with the stored token, then the lobby or the table, by the room's phase. */
  private resume(): Promise<void> {
    return this.run(async () => {
      const stored = loadSession();
      if (!stored) return this.notice('Nenhuma sala guardada.');
      const session = await this.connect();
      if (!session) return;
      // A lobby seat is freed by a drop: recoverSeat then enters the room again with the same name.
      const recovery = await session.recoverSeat(stored.code, stored.token, stored.name, { rejoinLobbyByName: true });
      if (!recovery.ok) {
        session.close(); // recoverSeat already dropped the stored token if the server said it is dead
        this.scene.restart({ notice: recovery.reason, code: recovery.prefillCode });
        return;
      }
      if (session.lastRoom?.phase === 'lobby') this.scene.start('Lobby', { session });
      else startOnlineTable(this, session); // a finished match shows its end screen from the final view
    });
  }
}
