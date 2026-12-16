import Phaser from 'phaser';
import { partnerOf, type PlayerView, type Suit } from '@truco/engine';
import type { SignalMessage } from '@truco/protocol';
import { devLog } from '../devHooks';
import { isHandInProgress } from '../handPhase';
import { DEPTH, SIGNAL_NOTICE } from '../layout';
import type { LocalTransport } from '../localTransport';
import type { NetworkSession } from '../network/NetworkSession';
import { untilShutdown } from '../scenes/online';
import { SignalBubble } from './SignalBubble';
import { SignalPanel } from './SignalPanel';
import { isFromPartner } from './signalFaces';
import { makeText } from './text';

/** Local match: the bot partner's i-th manilha face shows BOT_SIGNAL_SPACING_MS × (i + 1) after the deal, as the server's bots. */
export const BOT_SIGNAL_SPACING_MS = 1200;
/** How long a refused signal's reason stays up. */
const NOTICE_MS = 2500;

/**
 * The table's partner signals. Online: the button that sends them (enabled only while it makes sense) and the
 * partner's faces as they arrive. Local: the bot partner's faces at each deal, read from the local match.
 */
export class TableSignals {
  private readonly bubble: SignalBubble;
  private panel: SignalPanel | null = null;
  private notice: Phaser.GameObjects.Text | null = null;
  private hideNotice: Phaser.Time.TimerEvent | null = null;
  private botSignals: Phaser.Time.TimerEvent[] = [];
  private session: NetworkSession | null = null;
  private view: PlayerView | null = null;
  private ending = false;
  /** Debug only: every face shown, and every signal received online with the hand it came in. */
  private readonly shownLog: Suit[] = [];
  private readonly receivedLog: Array<SignalMessage & { hand: number }> = [];

  private constructor(private readonly scene: Phaser.Scene) {
    this.bubble = new SignalBubble(scene);
  }

  /** Online: `hand` is the number of hands dealt so far (only to tag the debug log). */
  static online(scene: Phaser.Scene, session: NetworkSession, hand: () => number): TableSignals {
    const t = new TableSignals(scene);
    t.session = session;
    t.notice = makeText(scene, SIGNAL_NOTICE.x, SIGNAL_NOTICE.y, '', 15, '#ffe3a8', { backgroundColor: '#000000cc', padding: { x: 10, y: 5 } })
      .setOrigin(0, 0.5)
      .setDepth(DEPTH.signals)
      .setVisible(false);
    t.panel = new SignalPanel(scene, (suit) => {
      void session.sendSignal(suit).then((ack) => {
        if (!ack.ok) t.showSignalRefusal(ack.reason);
      });
    });
    const onSignal = (m: SignalMessage): void => {
      if (!isFromPartner(m, session.seat)) return;
      devLog(t.receivedLog, { ...m, hand: hand() });
      t.show(m.suit);
    };
    untilShutdown(
      scene,
      session.onSignal(onSignal),
      session.onStatus(() => t.update()),
      session.onDisconnect(() => t.update()),
    );
    t.update();
    return t;
  }

  /** Local: the bot partner signals each manilha it holds at every deal; whatever is pending goes when the hand ends. */
  static local(scene: Phaser.Scene, local: LocalTransport): TableSignals {
    const t = new TableSignals(scene);
    local.onUpdate((u) => {
      const dealt = u.events.some((e) => e.type === 'handStarted');
      if (dealt || !isHandInProgress(u.view.phase)) t.cancelBotSignals();
      // Read at once: the queued animations lag behind the match.
      if (dealt) t.scheduleBotSignals(local);
    });
    return t;
  }

  /** A new view (or room state): online, the button is on only when a signal can reach a human partner now. */
  refresh(view: PlayerView | null, ending: boolean): void {
    this.view = view;
    this.ending = ending;
    this.update();
  }

  /** For the browser checks. */
  debug(): object {
    return {
      enabled: this.panel?.isEnabled ?? false,
      open: this.panel?.isOpen ?? false,
      faces: this.panel?.facePoints() ?? [],
      shown: this.bubble.shown,
      log: [...this.shownLog],
      received: [...this.receivedLog],
      refused: this.notice?.visible ? this.notice.text : '',
    };
  }

  /**
   * Online: on while a hand is being played (or decided, on a mão de onze), the partner is a connected human (a
   * bot partner signals by itself; a dropped one would get nothing) and this player's own connection is up.
   */
  private update(): void {
    const { panel, session } = this;
    if (!panel || !session) return;
    const partner = session.seat === null ? undefined : session.lastRoom?.seats[partnerOf(session.seat)];
    const partnerHere = partner?.kind === 'human' && partner.connected;
    const online = session.status.kind === 'online' && session.connected;
    panel.setEnabled(isHandInProgress(this.view?.phase) && partnerHere && online && !this.ending);
  }

  private show(suit: Suit): void {
    devLog(this.shownLog, suit);
    this.bubble.show(suit);
  }

  private showSignalRefusal(reason: string): void {
    const notice = this.notice;
    if (!notice?.active) return;
    notice.setText(reason).setVisible(true);
    this.hideNotice?.remove(false);
    this.hideNotice = this.scene.time.delayedCall(NOTICE_MS, () => notice.setVisible(false));
  }

  private cancelBotSignals(): void {
    for (const timer of this.botSignals) timer.remove(false);
    this.botSignals = [];
  }

  private scheduleBotSignals(local: LocalTransport): void {
    this.botSignals = local
      .partnerManilhas()
      .map((suit, i) => this.scene.time.delayedCall(BOT_SIGNAL_SPACING_MS * (i + 1), () => this.show(suit)));
  }
}
