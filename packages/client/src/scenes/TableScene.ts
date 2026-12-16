import Phaser from 'phaser';
import { isLegal, partnerOf, type Action, type PlayerView, type Seat, type Team } from '@truco/engine';
import { matchesView } from '../displayState';
import { EventQueue } from '../eventQueue';
import { betDialogModel, elevenDialogModel } from '../dialogModel';
import { FOLD_CONFIRM_MS, clickableSlots, correrAction, legalActionForSlot, pressCorrer, trucoAction } from '../inputMapping';
import { badgePosition, handCardPositions } from '../layout';
import { isFastMode, newMatchSeed } from '../session';
import { LocalTransport } from '../localTransport';
import type { GameTransport, SendResult } from '../transport';
import type { NetworkSession } from '../network/NetworkSession';
import { ActionButtons } from '../ui/ActionButtons';
import { BetDialog, ElevenDialog } from '../ui/dialogs';
import { HandView } from '../ui/HandView';
import { Hud } from '../ui/Hud';
import { SeatBadge } from '../ui/SeatBadge';
import { TableBackground } from '../ui/TableBackground';
import { TableContext } from '../ui/TableContext';
import { playEvent, zeroDurations } from '../ui/animations';
import { MusicPlayer } from '../ui/MusicPlayer';
import { applySoundSetting } from '../ui/sfx';
import { isTensionMoment } from '../ui/tension';
import { nextStakeLabel } from '../ui/stakeLabel';
import { LOCAL_SEATS, identityAt, seatDisplay, type SeatDisplay } from '../ui/seatNames';
import { PresenceStrip } from '../ui/PresenceStrip';
import { SignalBubble } from '../ui/SignalBubble';
import { SignalPanel } from '../ui/SignalPanel';
import { isFromPartner } from '../ui/signalFaces';
import { makeText } from '../ui/text';
import { exposeSessionHooks, untilShutdown, watchConnection } from './online';
import type { RoomStateMessage, SignalMessage } from '@truco/protocol';
import { devExpose, markScene } from '../devHooks';

const SEATS: Seat[] = [0, 1, 2, 3];
/** The bot partner's signals (local match): the i-th manilha's face shows this much after the deal times (i + 1), as online. */
const BOT_SIGNAL_SPACING_MS = 1200;
/** How long a refused signal's reason stays up. */
const SIGNAL_ERROR_MS = 2500;

/** Dev-only `?score=11-5` starts the match with those scores (11-11 gives an iron hand). */
function initialScoresFromUrl(): [number, number] | undefined {
  if (!import.meta.env.DEV) return undefined;
  const m = /^(\d{1,2})-(\d{1,2})$/.exec(new URLSearchParams(window.location.search).get('score') ?? '');
  if (!m) return undefined;
  const a = Math.min(11, Number(m[1]));
  const b = Math.min(11, Number(m[2]));
  return [a, b];
}

/** Local match against bots (the default), or an online seat whose transport the lobby built. Online lists are in screen order. */
export type TableSceneData =
  | { mode: 'local'; seed?: number }
  | { mode: 'online'; transport: GameTransport; seats: SeatDisplay; session: NetworkSession };

/** Callers that predate `mode` pass `{ seed }`; Phaser passes `{}` when there is no data. */
type TableSceneInput = TableSceneData | { mode?: undefined; seed?: number } | undefined;

export class TableScene extends Phaser.Scene {
  private transport!: GameTransport;
  private ctx!: TableContext;
  private music!: MusicPlayer;
  private buttons!: ActionButtons;
  private armedView: PlayerView | null = null;
  private foldTimer: Phaser.Time.TimerEvent | null = null;
  private betDialog!: BetDialog;
  private elevenDialog!: ElevenDialog;
  private queue = new EventQueue();
  private latest: PlayerView | null = null;
  /** Set when an action was sent; cleared by the next update, so a double click sends once. */
  private awaitingUpdate = false;
  /** Bumped on every send, so a late failure of an older action cannot unlock a newer one. */
  private sendSeq = 0;
  /** Seat names and bot flags in screen order (the fixed local ones, or the room's). */
  private seats: SeatDisplay = LOCAL_SEATS;
  /** Online only: the session that holds this seat (never stopped by the table). */
  private session: NetworkSession | null = null;
  private badges = new Map<Seat, SeatBadge>();
  private presence: PresenceStrip | null = null;
  private sentLog: Action[] = [];
  /** Debug only: every `cardPlayed` event received (screen seats). */
  private playedLog: Array<{ seat: Seat; card: unknown; hand: number }> = [];
  private ending = false;
  /**
   * The match-over view has arrived: the transport is stopped at once, so a rematch dealt while the final
   * animations still play waits in the session for the next table instead of replacing this match's end.
   */
  private matchOver = false;
  /** Debug only: how many `handStarted` events this scene received. */
  private handsStarted = 0;
  /** The partner's signal face (both modes). */
  private signalBubble!: SignalBubble;
  /** Online only: the button and faces to signal the partner. */
  private signalPanel: SignalPanel | null = null;
  /** Local only: the bot partner's signals still to show this hand. */
  private botSignals: Phaser.Time.TimerEvent[] = [];
  /** Online only: why the last signal was refused, shown briefly. */
  private signalNotice: Phaser.GameObjects.Text | null = null;
  /** Debug only: every signal received online (server seats), with the hand (handsStarted) it came in. */
  private signalLog: Array<SignalMessage & { hand: number }> = [];

  constructor() {
    super('Table');
  }

  create(data?: TableSceneInput): void {
    const fast = isFastMode();
    // Set before anything is built: Phaser reuses this instance, so a local match must not see the last online session.
    this.session = data?.mode === 'online' ? data.session : null;
    if (fast) zeroDurations();
    this.queue = new EventQueue();
    this.latest = null;
    this.awaitingUpdate = false;
    // sendSeq is never reset: Phaser reuses this instance, and a late failure from the previous match must not match a new send.
    this.ending = false;
    this.matchOver = false;
    this.handsStarted = 0;
    this.sentLog = [];
    this.playedLog = [];
    this.presence = null;
    this.signalPanel = null;
    this.signalNotice = null;
    this.botSignals = [];
    this.signalLog = [];
    this.resetFoldState();
    new TableBackground(this);
    const seats: SeatDisplay = data?.mode === 'online' ? { names: [...data.seats.names], bots: [...data.seats.bots] } : LOCAL_SEATS;
    this.seats = seats;
    const hands = new Map<Seat, HandView>();
    const badges = new Map<Seat, SeatBadge>();
    for (const seat of SEATS) {
      const p = badgePosition(seat);
      badges.set(seat, new SeatBadge(this, seat, p.x, p.y, identityAt(seats, seat)));
      hands.set(seat, new HandView(this, seat));
    }
    const hud = new Hud(this, this.session);
    this.badges = badges;
    this.ctx = new TableContext(this, hands, hud, badges);
    this.buttons = new ActionButtons(this);
    hands.get(0)!.onSlotClick = (slot) => this.onSlotClick(slot);
    this.buttons.onTruco = () => this.sendFromView(trucoAction);
    this.buttons.onRun = () => this.onCorrer();
    this.betDialog = new BetDialog(this, () => this.seats.names);
    this.elevenDialog = new ElevenDialog(this);
    this.betDialog.onChoose = (a) => this.sendDialogAction(a);
    this.elevenDialog.onChoose = (a) => this.sendDialogAction(a);
    this.signalBubble = new SignalBubble(this);
    this.queue.onIdle(() => this.settle());
    applySoundSetting(this);
    this.music = new MusicPlayer(this);
    this.music.setMood('calm');

    if (data?.mode === 'online') {
      // The connection belongs to the session: stop() on this transport only detaches its listeners.
      this.transport = data.transport;
      this.watchRoom(data.session);
      this.watchSignals(data.session);
    } else {
      const local = new LocalTransport({
        seed: data?.seed ?? newMatchSeed(),
        initialScores: initialScoresFromUrl(),
        ...(fast ? { botDelayMs: 0, nextHandDelayMs: 0 } : {}),
      });
      this.transport = local;
      this.transport.onUpdate((u) => this.botPartnerSignals(local, u.view, u.events.some((e) => e.type === 'handStarted')));
    }
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.teardown());
    this.transport.onUpdate((u) => {
      if (this.ending || this.matchOver) return;
      this.handsStarted += u.events.filter((e) => e.type === 'handStarted').length;
      if (import.meta.env.DEV) for (const e of u.events) if (e.type === 'cardPlayed') this.playedLog.push({ seat: e.seat, card: e.card, hand: this.handsStarted });
      this.latest = u.view;
      this.awaitingUpdate = false;
      // Events drive the screen one by one; the view only gates input and reconciles at idle.
      for (const e of u.events) {
        this.queue.enqueue(async () => {
          await playEvent(this, e, this.ctx);
          this.syncMusic();
        });
      }
      if (u.view.phase === 'matchOver') {
        this.matchOver = true;
        this.transport.stop();
      }
      if (!this.queue.busy) this.settle();
      else this.refreshInput();
      this.refreshSignals();
    });
    this.exposeDebug();
    markScene('Table');
    this.transport.start();
  }

  /** Queue is idle: make sure the screen agrees with the latest view, then re-evaluate input. */
  private settle(): void {
    const view = this.latest;
    if (!view) return;
    if (!matchesView(this.ctx.display, view)) this.ctx.rebuild(view);
    this.syncMusic();
    this.refreshInput();
    if (view.phase === 'matchOver' && view.winner !== null) this.goToEnd(view.winner, view.scores);
  }

  /** The match is over and the event queue is idle: show the final table briefly, then the end scene. */
  private goToEnd(winner: Team, scores: [number, number]): void {
    if (this.ending) return;
    this.ending = true;
    this.transport.stop();
    const go = (): void => {
      this.scene.start('End', { winner, scores, names: this.seats.names, session: this.session ?? undefined });
    };
    if (isFastMode()) go();
    else this.time.delayedCall(1400, go);
  }

  /** Online: seat names follow the room, a strip says who dropped (a bot plays for them) or came back. */
  private watchRoom(session: NetworkSession): void {
    const presence = new PresenceStrip(this);
    this.presence = presence;
    const onRoom = (room: RoomStateMessage): void => {
      const viewer = session.seat;
      if (viewer !== null) {
        const seats = seatDisplay(room, viewer);
        this.seats = seats;
        for (const [seat, badge] of this.badges) badge.setIdentity(identityAt(seats, seat));
      }
      presence.update(room, viewer);
      this.refreshSignals();
    };
    if (session.lastRoom) onRoom(session.lastRoom);
    untilShutdown(this, session.onRoomState(onRoom));
    watchConnection(this, session);
    exposeSessionHooks(session);
  }

  /** Online: the signal button (sends to the partner) and the partner's signals shown over their seat. */
  private watchSignals(session: NetworkSession): void {
    const error = makeText(this, 20, 412, '', 15, '#ffe3a8', { backgroundColor: '#000000cc', padding: { x: 10, y: 5 } })
      .setOrigin(0, 0.5)
      .setDepth(260)
      .setVisible(false);
    this.signalNotice = error;
    let hideError: Phaser.Time.TimerEvent | null = null;
    this.signalPanel = new SignalPanel(this, (suit) => {
      void session.sendSignal(suit).then((ack) => {
        if (ack.ok || !error.active) return;
        error.setText(ack.reason).setVisible(true);
        hideError?.remove(false);
        hideError = this.time.delayedCall(SIGNAL_ERROR_MS, () => error.setVisible(false));
      });
    });
    const onSignal = (m: SignalMessage): void => {
      if (!isFromPartner(m, session.seat)) return;
      if (import.meta.env.DEV) this.signalLog.push({ ...m, hand: this.handsStarted });
      this.signalBubble.show(m.suit);
    };
    untilShutdown(
      this,
      session.onSignal(onSignal),
      session.onStatus(() => this.refreshSignals()),
      session.onDisconnect(() => this.refreshSignals()),
    );
    this.refreshSignals();
  }

  /**
   * Online: signals are on while a hand is being played (or decided, on a mão de onze) and the partner is a
   * connected human (a bot partner signals by itself; a dropped one would get nothing), and this player's own
   * connection is up.
   */
  private refreshSignals(): void {
    const panel = this.signalPanel;
    const session = this.session;
    if (!panel || !session) return;
    const phase = this.latest?.phase;
    const inHand = phase === 'inHand' || phase === 'elevenDecision';
    const partner = session.seat === null ? undefined : session.lastRoom?.seats[partnerOf(session.seat)];
    const partnerHere = partner?.kind === 'human' && partner.connected;
    const online = session.status.kind === 'online' && session.connected;
    panel.setEnabled(inHand && partnerHere && online && !this.ending && !this.matchOver);
  }

  /**
   * Local: at each deal the bot partner signals each manilha it holds, spaced as the server's bots do. Read at once
   * (the queued animations lag behind the match); dropped when the hand ends.
   */
  private botPartnerSignals(local: LocalTransport, view: PlayerView, dealt: boolean): void {
    const handGoing = view.phase === 'inHand' || view.phase === 'elevenDecision';
    if (!dealt && handGoing) return;
    for (const t of this.botSignals) t.remove(false);
    this.botSignals = [];
    if (!dealt) return;
    this.botSignals = local
      .partnerManilhas()
      .map((suit, i) => this.time.delayedCall(BOT_SIGNAL_SPACING_MS * (i + 1), () => this.signalBubble.show(suit)));
  }

  /** Tense music at decisive moments (12-point hand, a team that could reach 12, a team at 9+), calm otherwise. */
  private syncMusic(): void {
    this.music.setMood(isTensionMoment(this.ctx.display) ? 'tense' : 'calm');
  }

  /** Scene shutdown: nothing from this match may outlive it. */
  private teardown(): void {
    this.music.stop();
    this.resetFoldState();
    this.ending = true;
    this.transport.stop();
    this.time.removeAllEvents();
    this.tweens.killAll();
  }

  private inputEnabled(): boolean {
    return this.latest !== null && !this.ending && !this.matchOver && !this.queue.busy && !this.awaitingUpdate;
  }

  private refreshInput(): void {
    const view = this.latest;
    const on = view !== null && this.inputEnabled();
    if (this.foldArmed && (!on || view !== this.armedView)) this.disarmFold();
    this.ctx.hands.get(0)!.setClickable(on && view ? clickableSlots(view) : []);
    this.buttons.setEnabled(on && !!view && !!trucoAction(view), on && !!view && !!correrAction(view));
    if (view) this.buttons.setTrucoLabel(nextStakeLabel(view.stake));
    // Dialogs exist only while input is allowed and the view's legal actions ask for an answer.
    this.betDialog.sync(on && view ? betDialogModel(view) : null);
    this.elevenDialog.sync(on && view ? elevenDialogModel(view) : null);
  }

  /** A dialog button was clicked: send its (legal) action once. */
  private sendDialogAction(action: Action): void {
    if (!this.inputEnabled() || !this.latest) return;
    if (isLegal(this.latest.legal, action)) this.send(action);
  }

  private onSlotClick(slot: number): void {
    if (!this.inputEnabled() || !this.latest) return;
    const action = legalActionForSlot(this.latest, slot);
    if (action) this.send(action);
  }

  /** CORRER: declining a bet sends at once; the individual fold needs a second click within FOLD_CONFIRM_MS. */
  private onCorrer(): void {
    if (!this.inputEnabled() || !this.latest) return;
    const press = pressCorrer(this.latest, this.foldArmed);
    if (press.send) {
      this.disarmFold();
      this.send(press.send);
    } else if (press.armed) {
      this.armFold();
    }
  }

  /** The individual fold awaits its confirming click (the view it was armed on is remembered). */
  private get foldArmed(): boolean {
    return this.armedView !== null;
  }

  private armFold(): void {
    this.disarmFold();
    this.armedView = this.latest;
    this.foldTimer = this.time.delayedCall(FOLD_CONFIRM_MS, () => this.disarmFold());
    this.buttons.setRunConfirming(true);
  }

  /** Drops any armed confirmation without touching the buttons (they may not exist yet in create, or are being torn down). */
  private resetFoldState(): void {
    this.foldTimer?.remove(false);
    this.foldTimer = null;
    this.armedView = null;
  }

  private disarmFold(): void {
    this.resetFoldState();
    this.buttons.setRunConfirming(false);
  }

  private sendFromView(pick: (v: PlayerView) => Action | null): void {
    if (!this.inputEnabled() || !this.latest) return;
    const action = pick(this.latest);
    if (action) this.send(action);
  }

  private send(action: Action): void {
    const seq = ++this.sendSeq;
    this.awaitingUpdate = true;
    this.sentLog.push(action);
    this.refreshInput();
    let result: Promise<SendResult>;
    try {
      result = this.transport.send(action);
    } catch (err) {
      // Never leave input locked if the transport fails.
      this.unlockAfterFailedSend(seq);
      console.error('send failed', err);
      return;
    }
    // On success the update that follows unlocks input; a refusal (illegal, timeout...) must unlock it here.
    result.then(
      (r) => {
        if (r.ok) return;
        console.warn('action refused:', r.reason);
        this.unlockAfterFailedSend(seq);
      },
      (err: unknown) => {
        console.error('send failed', err);
        this.unlockAfterFailedSend(seq);
      },
    );
  }

  private unlockAfterFailedSend(seq: number): void {
    if (this.ending || seq !== this.sendSeq || !this.awaitingUpdate) return;
    this.awaitingUpdate = false;
    this.refreshInput();
  }

  /** Read-only hooks for browser tests (Playwright). */
  private exposeDebug(): void {
    devExpose('__truco', {
      view: () => this.latest,
      display: () => this.ctx.display,
      busy: () => this.queue.busy,
      sent: () => this.sentLog,
      tableSprites: () => this.ctx.tableSprites.map((t) => ({ seat: t.seat, x: t.image.x, y: t.image.y, angle: t.image.angle })),
      slow: (f: number) => {
        this.tweens.timeScale = f;
        this.time.timeScale = f;
      },
      dialogs: () => ({ bet: this.betDialog.visible, eleven: this.elevenDialog.visible }),
      dialogButtons: () => [...this.betDialog.buttonPoints(), ...this.elevenDialog.buttonPoints()],
      handSlots: () => handCardPositions(0, this.latest?.handSizes[0] ?? 0).map((p) => ({ x: p.x, y: p.y })),
      hudScores: () => this.ctx.hud.scoreTexts(),
      handsStarted: () => this.handsStarted,
      help: () => this.ctx.hud.help.visible,
      runLabel: () => this.buttons.runLabel(),
      clickSlot: (slot: number) => this.onSlotClick(slot),
      seats: () => ({ names: this.seats.names, bots: this.seats.bots }),
      played: () => this.playedLog,
      presence: () => this.presence?.shown ?? '',
      signals: () => ({
        enabled: this.signalPanel?.isEnabled ?? false,
        open: this.signalPanel?.isOpen ?? false,
        faces: this.signalPanel?.facePoints() ?? [],
        shown: this.signalBubble.shown,
        log: [...this.signalBubble.log],
        received: [...this.signalLog],
        refused: this.signalNotice?.visible ? this.signalNotice.text : '',
      }),
    });
  }
}
