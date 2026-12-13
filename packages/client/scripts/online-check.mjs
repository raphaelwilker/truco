// Usage: node scripts/online-check.mjs   (from packages/client; PLAYWRIGHT_MODULE and SHOTS as in match-check.mjs)
// Starts its own game server (npm start -w @truco/server, short pace) on a free port, a Vite dev server and a
// `vite preview` of a production build (both with VITE_SERVER_URL pointing at it), and stops them at the end.
// Two players in separate browser contexts: create/join/start, own hand at the bottom, a card seen in the right
// place, drop + "caiu" strip + rejoin from the menu, automatic reconnection, a whole match, rematch, the seat
// taken over by a second tab, a server restart mid-match (back to the menu with a notice), a bad stored session,
// the production bundle, and zero console errors.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? 'playwright');
const SHOTS = process.env.SHOTS ?? 'shots';
const CLIENT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = join(CLIENT, '..', '..');

const freePort = () =>
  new Promise((resolve, reject) => {
    const srv = createServer();
    srv.once('error', reject);
    srv.listen(0, () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });

const children = new Set();
// Whatever happens, no process started here outlives the script.
process.on('exit', () => {
  for (const c of children) {
    try {
      process.kill(-c.pid, 'SIGKILL');
    } catch {}
  }
});
/** Starts a command in its own process group (npm -> tsx leaves grandchildren), output to `logs`. */
function start(cmd, args, cwd, env) {
  const child = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  child.log = '';
  child.stdout.on('data', (d) => (child.log += d));
  child.stderr.on('data', (d) => (child.log += d));
  children.add(child);
  return child;
}
async function stop(child) {
  if (!children.delete(child) || child.exitCode !== null) return;
  const gone = new Promise((r) => child.once('exit', r));
  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch {}
  await Promise.race([gone, new Promise((r) => setTimeout(r, 5000))]);
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {}
}
async function waitHttp(url, child, ms = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (child.exitCode !== null) throw new Error(`${url}: process exited\n${child.log}`);
    try {
      if ((await fetch(url)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`${url}: not up\n${child.log}`);
}
const run = (cmd, args, cwd, env) =>
  new Promise((resolve, reject) => {
    const c = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, stdio: 'ignore' });
    c.once('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} ${args.join(' ')} exited ${code}`))));
  });

const [serverPort, devPort, previewPort] = [await freePort(), await freePort(), await freePort()];
const serverUrl = `http://localhost:${serverPort}`;
const base = `http://localhost:${devPort}`;
const preview = `http://localhost:${previewPort}`;
const serverEnv = {
  PORT: String(serverPort),
  CORS_ORIGIN: `${base},${preview}`,
  BOT_DELAY_MS: '60',
  NEXT_HAND_DELAY_MS: '200',
  PARTNER_WAIT_MS: '1500',
};
const startServer = async () => {
  const s = start('npm', ['start', '-w', '@truco/server'], ROOT, serverEnv);
  await waitHttp(`${serverUrl}/healthz`, s);
  return s;
};
let server = await startServer();
const dev = start('npx', ['vite', '--port', String(devPort), '--strictPort'], CLIENT, { VITE_SERVER_URL: serverUrl });
await waitHttp(base, dev);
const outDir = mkdtempSync(join(tmpdir(), 'truco-online-check-'));
await run('npx', ['vite', 'build', '--outDir', outDir, '--emptyOutDir'], CLIENT, { VITE_SERVER_URL: serverUrl });
const prev = start('npx', ['vite', 'preview', '--port', String(previewPort), '--strictPort', '--outDir', outDir], CLIENT, {});
await waitHttp(preview, prev);
console.log(`server ${serverUrl}, dev ${base}, preview ${preview}`);

const browser = await chromium.launch();
const errors = [];
const check = (ok, msg) => {
  if (ok) console.log(`ok: ${msg}`);
  else errors.push(msg);
};

/** While the server is down on purpose, the browser logs failed socket.io requests; those are expected. */
let serverDown = false;
const EXPECTED_WHILE_DOWN = /ERR_CONNECTION_REFUSED|WebSocket connection to .* failed|Failed to load resource/;
function watch(page, label) {
  page.on('console', (m) => m.type() === 'error' && !(serverDown && EXPECTED_WHILE_DOWN.test(m.text())) && errors.push(`${label}: ${m.text()}`));
  page.on('pageerror', (e) => errors.push(`${label}: ${e.message}`));
}

async function openMenu(ctx, label, query = '?fast=1') {
  const page = await ctx.newPage({ viewport: { width: 1280, height: 720 } });
  watch(page, label);
  await page.goto(`${base}/${query}`);
  await page.waitForFunction(() => window.__trucoScene === 'Menu', null, { timeout: 15000 });
  await page.waitForTimeout(300);
  return page;
}

const scene = (page) => page.evaluate(() => window.__trucoScene);
const waitScene = (page, name, timeout = 15000) =>
  page.waitForFunction((n) => window.__trucoScene === n && (n !== 'Table' || (window.__truco && window.__truco.view())), name, { timeout });

/** One click for this page if it is its turn (dialog first, else the first legal card); returns whether it clicked. */
async function step(page) {
  const st = await page.evaluate(() => {
    if (window.__trucoScene !== 'Table') return { scene: window.__trucoScene };
    const t = window.__truco;
    const v = t.view();
    if (!v || t.busy()) return {};
    const btns = t.dialogButtons();
    if (btns.length) return { click: [btns[0].x, btns[0].y] };
    const hand = v.hands[0];
    for (let i = 0; i < v.handSizes[0]; i++) {
      const ok = v.legal.some(
        (a) => (a.type === 'playBlind' && a.slot === i) || (a.type === 'play' && hand && hand[i] && a.card.rank === hand[i].rank && a.card.suit === hand[i].suit),
      );
      if (ok) {
        const p = t.handSlots()[i];
        return { click: [p.x, p.y] };
      }
    }
    return {};
  });
  if (!st.click) return false;
  const before = await page.evaluate(() => window.__truco.sent().length);
  await page.mouse.click(...st.click);
  for (let i = 0; i < 30; i++) {
    const now = await page.evaluate(() => (window.__trucoScene === 'Table' ? window.__truco.sent().length : -1));
    if (now !== before) break;
    await page.waitForTimeout(10);
  }
  return true;
}

/** Plays for every page in the list until `done()` holds. */
async function playUntil(pages, done, label, ms = 120000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await done()) return;
    let clicked = false;
    for (const p of pages) if (!p.isClosed()) clicked = (await step(p)) || clicked;
    if (!clicked) await pages[0].waitForTimeout(20);
  }
  throw new Error(`${label}: timeout`);
}

// Shared by the scenarios below, which run in order: A's and B's pages and the names B saw at the start.
let a;
let b;
let seatsB;

/** create / join / start */
async function createAndJoin() {
  a = await openMenu(ctxA, 'A');
  await a.screenshot({ path: `${SHOTS}/online-menu.png` });
  await a.fill('#truco-name', 'Ana');
  await a.mouse.click(395, 622); // Criar sala
  await waitScene(a, 'Lobby');
  const code = await a.evaluate(() => window.__trucoLobby.code);
  check(/^[BCDFGHJKLMNPQRSTVWXZ]{4}$/.test(code), `room created with code ${code}`);

  b = await openMenu(ctxB, 'B');
  await b.fill('#truco-name', 'Bia');
  await b.fill('#truco-code', code.toLowerCase());
  await b.mouse.click(885, 622); // Entrar na sala
  await waitScene(b, 'Lobby');
  await a.waitForFunction(() => window.__trucoLobby.seats[1].name === 'Bia', null, { timeout: 5000 });
  const lobbyA = await a.evaluate(() => window.__trucoLobby);
  const lobbyB = await b.evaluate(() => window.__trucoLobby);
  check(lobbyA.creator && !lobbyB.creator, 'only the creator gets "Iniciar"');
  check(lobbyA.seats[0].tags.includes('criador') && lobbyA.seats[2].empty, `lobby seats ${JSON.stringify(lobbyA.seats)}`);
  await a.screenshot({ path: `${SHOTS}/online-lobby-a.png` });
  await b.screenshot({ path: `${SHOTS}/online-lobby-b.png` });
}

/** a drop in the lobby frees the seat; the session enters the room again by itself and stays in the lobby */
async function lobbyDrop() {
  await b.evaluate(() => window.__trucoNet.drop());
  await b.waitForFunction(() => window.__trucoScene === 'Lobby' && window.__trucoNet.status() === 'online' && window.__trucoLobby.seats.some((s) => s.tags.includes('você')), null, { timeout: 15000 }).then(
    () => check(true, 'lobby drop: B entered the room again and stays in the lobby'),
    () => check(false, 'lobby drop: B did not get back into the lobby'),
  );
  await a.waitForFunction(() => window.__trucoLobby.seats.filter((s) => s.name === 'Bia').length === 1, null, { timeout: 5000 }).then(
    () => check(true, "lobby drop: A sees Bia once in the lobby"),
    () => check(false, "lobby drop: A's lobby does not show Bia once"),
  );
}

/** the creator starts: names in screen order, own hand at the bottom */
async function startAndCheckSeats() {
  await a.mouse.click(640, 595); // Iniciar
  await waitScene(a, 'Table');
  await waitScene(b, 'Table');
  const seatsA = await a.evaluate(() => window.__truco.seats());
  seatsB = await b.evaluate(() => window.__truco.seats());
  check(JSON.stringify(seatsA.names) === JSON.stringify(['Ana', 'Bia', 'Bot 3', 'Bot 4']), `A sees ${seatsA.names}`);
  check(JSON.stringify(seatsB.names) === JSON.stringify(['Bia', 'Bot 3', 'Bot 4', 'Ana']), `B sees ${seatsB.names}`);
  check(JSON.stringify(seatsB.bots) === JSON.stringify([false, true, true, false]), `B bots ${seatsB.bots}`);
  for (const [p, n] of [[a, 'A'], [b, 'B']]) {
    const h = await p.evaluate(() => window.__truco.view().hands.map((x) => (x ? x.length : null)));
    check(h[0] !== null && h.slice(1).every((x) => x === null), `${n}: own hand at the bottom, the others face down (${JSON.stringify(h)})`);
  }
  await a.screenshot({ path: `${SHOTS}/online-table-a.png` });
  await b.screenshot({ path: `${SHOTS}/online-table-b.png` });
}

/** A plays a card; B sees it come from screen seat 3 (server seat 0 seen by server seat 1) */
async function cardSeenFromTheRightSeat() {
  await playUntil([a, b], async () => (await a.evaluate(() => window.__truco.sent().filter((x) => x.type === 'play').length)) > 0, 'A plays');
  const played = await a.evaluate(() => window.__truco.sent().filter((x) => x.type === 'play')[0].card);
  await b.waitForFunction(
    (c) => window.__truco.played().some((p) => p.seat === 3 && p.card && p.card.rank === c.rank && p.card.suit === c.suit),
    played,
    { timeout: 5000 },
  ).then(
    () => check(true, `B saw A's ${played.rank}${played.suit} at screen seat 3`),
    () => check(false, "B did not see A's card at screen seat 3"),
  );
}

/** B drops: A's strip says so and a bot plays for B */
async function dropAndBotPlays() {
  await b.close();
  await a.waitForFunction(() => /Bia caiu/.test(window.__truco.presence()), null, { timeout: 5000 }).then(
    () => check(true, 'A shows "Bia caiu — o bot joga por ele"'),
    () => check(false, 'A did not show the "caiu" strip'),
  );
  const seat1Before = await a.evaluate(() => window.__truco.played().filter((p) => p.seat === 1).length);
  await playUntil([a], async () => (await a.evaluate(() => window.__truco.played().filter((p) => p.seat === 1).length)) > seat1Before, 'bot plays for B');
  check(true, 'the bot played for the dropped seat');
  await a.screenshot({ path: `${SHOTS}/online-dropped-a.png` });
}

/** B comes back from the menu with the stored token */
async function rejoinFromMenu() {
  b = await openMenu(ctxB, 'B2');
  check(await b.evaluate(() => window.__trucoMenu.resume), 'menu offers "Voltar para a sala"');
  await b.screenshot({ path: `${SHOTS}/online-menu-resume.png` });
  await b.mouse.click(640, 692);
  await waitScene(b, 'Table');
  await a.waitForFunction(() => /Bia voltou/.test(window.__truco.presence()) && !/caiu/.test(window.__truco.presence()), null, { timeout: 5000 }).then(
    () => check(true, 'B rejoined; A shows "Bia voltou"'),
    () => check(false, 'A did not show "voltou" after the rejoin'),
  );
  check(JSON.stringify((await b.evaluate(() => window.__truco.seats())).names) === JSON.stringify(seatsB.names), 'B keeps its seat after rejoin');
  await a.screenshot({ path: `${SHOTS}/online-back-a.png` });
  await b.screenshot({ path: `${SHOTS}/online-back-b.png` });
}

/** the connection breaks under B: socket.io reconnects and the session rejoins by itself */
async function automaticReconnection() {
  await b.evaluate(() => window.__trucoNet.drop());
  await b.waitForFunction(() => window.__trucoNet.status() === 'reconnecting', null, { timeout: 3000 }).catch(() => {});
  await b.screenshot({ path: `${SHOTS}/online-reconnecting-b.png` });
  await b.waitForFunction(() => window.__trucoNet.status() === 'online' && window.__trucoScene === 'Table', null, { timeout: 15000 }).then(
    () => check(true, 'automatic reconnection rejoined the seat'),
    () => check(false, 'automatic reconnection did not come back online'),
  );
  const sentB = await b.evaluate(() => window.__truco.sent().length);
  await playUntil([a, b], async () => (await b.evaluate(() => window.__truco.sent().length)) > sentB, 'B plays after reconnecting');
  check(true, 'B can play after reconnecting');
}

/** whole match, then rematch */
async function wholeMatchAndRematch() {
  await playUntil([a, b], async () => (await scene(a)) === 'End' && (await scene(b)) === 'End', 'match end', 240000);
  await a.waitForTimeout(300);
  const endA = await a.evaluate(() => window.__trucoEnd);
  const endB = await b.evaluate(() => window.__trucoEnd);
  check(endA.creator && !endB.creator, '"Jogar de novo" only for the creator; B waits');
  await a.screenshot({ path: `${SHOTS}/online-end-a.png` });
  await b.screenshot({ path: `${SHOTS}/online-end-b.png` });
  await a.mouse.click(640, 540); // Jogar de novo
  for (const [p, n] of [[a, 'A'], [b, 'B']]) {
    await p
      .waitForFunction(() => window.__trucoScene === 'Table' && window.__truco.view() && window.__truco.view().phase !== 'matchOver', null, { timeout: 10000 })
      .then(
        async () => {
          const s = await p.evaluate(() => ({ scores: window.__truco.view().scores, started: window.__truco.handsStarted(), sent: window.__truco.sent().length }));
          check(s.scores[0] === 0 && s.scores[1] === 0 && s.started === 1 && s.sent === 0, `${n}: rematch starts fresh ${JSON.stringify(s)}`);
        },
        () => check(false, `${n}: rematch did not reopen the table`),
      );
  }
  await a.screenshot({ path: `${SHOTS}/online-rematch-a.png` });
  await b.screenshot({ path: `${SHOTS}/online-rematch-b.png` });
}

/** rematch while B still plays the final animations: B must still see its end screen */
async function rematchDuringFinalAnimations() {
  // B continues this match without ?fast (real animation times), coming back through "Voltar para a sala".
  await b.close();
  b = await openMenu(ctxB, 'B-slow', '');
  await b.mouse.click(640, 692);
  await waitScene(b, 'Table', 20000);
  const endsBefore = await b.evaluate(() => window.__trucoEndCount ?? 0);
  await playUntil([a, b], async () => (await scene(a)) === 'End', 'second match end (A)', 400000);
  // Stretch B's remaining animations so the rematch surely lands while they play.
  const bBusy = await b.evaluate(() => {
    if (window.__trucoScene !== 'Table') return false;
    window.__truco.slow(0.2);
    return window.__truco.busy();
  });
  await a.mouse.click(640, 540); // Jogar de novo, at once
  console.log(`B still animating when A asked for the rematch: ${bBusy}`);
  await b.waitForFunction((n) => (window.__trucoEndCount ?? 0) > n, endsBefore, { timeout: 60000 }).then(
    () => check(true, 'B saw its end screen even though the rematch started during its final animations'),
    () => check(false, 'B skipped its end screen (rematch consumed by the old table)'),
  );
  await b.evaluate(() => window.__truco && window.__truco.slow(1));
  await b
    .waitForFunction(() => window.__trucoScene === 'Table' && window.__truco.view() && window.__truco.view().phase !== 'matchOver' && window.__truco.view().scores.join() === '0,0', null, { timeout: 20000 })
    .then(
      () => check(true, 'B then joined the rematch'),
      () => check(false, 'B did not reach the rematch table'),
    );
}

/** the same seat opened in a second tab: the new tab takes it, the old one goes to the menu (no tug of war) */
async function secondTabTakesSeat() {
  const b2 = await openMenu(ctxB, 'B-tab2');
  await b2.mouse.click(640, 692); // Voltar para a sala
  await waitScene(b2, 'Table');
  await b.waitForFunction(() => window.__trucoScene === 'Menu' && /outra aba/.test(window.__trucoMenu.notice()), null, { timeout: 8000 }).then(
    () => check(true, 'second tab took the seat; the first went to the menu with "outra aba"'),
    () => check(false, 'first tab did not leave after the takeover'),
  );
  await b.waitForTimeout(1500);
  check((await scene(b2)) === 'Table' && (await b2.evaluate(() => window.__trucoNet.status())) === 'online', 'the new tab keeps the seat');
  await b.screenshot({ path: `${SHOTS}/online-takeover-old-tab.png` });
  await b.close();
  b = b2;
}

/** the server restarts mid-match (rooms are in memory): rejoin is refused, both go to the menu with a notice */
async function serverRestart() {
  serverDown = true;
  await stop(server);
  await a.waitForFunction(() => window.__trucoNet.status() === 'reconnecting', null, { timeout: 8000 }).catch(() => {});
  await a.screenshot({ path: `${SHOTS}/online-server-down-a.png` });
  // A gives up from the "Reconectando…" overlay: "Sair" leaves for good.
  await a.mouse.click(640, 430);
  await a.waitForFunction(() => window.__trucoScene === 'Menu' && !window.__trucoMenu.resume, null, { timeout: 5000 }).then(
    () => check(true, 'A: "Sair" on the reconnecting overlay goes to the menu and forgets the room'),
    () => check(false, 'A: "Sair" on the reconnecting overlay did not leave'),
  );
  server = await startServer();
  for (const [p, n] of [[b, 'B']]) {
    await p.waitForFunction(() => window.__trucoScene === 'Menu' && window.__trucoMenu.notice() !== '' && !window.__trucoMenu.resume, null, { timeout: 25000 }).then(
      async () => check(true, `${n}: server restart -> menu with notice "${await p.evaluate(() => window.__trucoMenu.notice())}"`),
      () => check(false, `${n}: server restart did not end on the menu with a notice`),
    );
  }
  await a.waitForTimeout(500);
  serverDown = false;
  await a.screenshot({ path: `${SHOTS}/online-server-restart-a.png` });
}

/** a stored session the server does not know: notice, back to a menu without the resume button */
async function badStoredSession() {
  const ctxC = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await ctxC.addInitScript(() => {
    if (!sessionStorage.getItem('seeded')) {
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('truco.session', JSON.stringify({ code: 'ZZZZ', token: 'nope', name: 'Caio' }));
    }
  });
  const c = await openMenu(ctxC, 'C');
  await c.mouse.click(640, 692);
  await c.waitForFunction(() => window.__trucoScene === 'Menu' && window.__trucoMenu && !window.__trucoMenu.resume && window.__trucoMenu.notice() !== '', null, { timeout: 5000 }).then(
    async () => check(true, `bad stored session: notice "${await c.evaluate(() => window.__trucoMenu.notice())}"`),
    () => check(false, 'bad stored session did not come back to the menu with a notice'),
  );
  await c.screenshot({ path: `${SHOTS}/online-bad-session.png` });
  await ctxC.close();
}

const ctxA = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const ctxB = await browser.newContext({ viewport: { width: 1280, height: 720 } });
try {
  await createAndJoin();
  await lobbyDrop();
  await startAndCheckSeats();
  await cardSeenFromTheRightSeat();
  await dropAndBotPlays();
  await rejoinFromMenu();
  await automaticReconnection();
  await wholeMatchAndRematch();
  await rematchDuringFinalAnimations();
  await secondTabTakesSeat();
  await serverRestart();
  await badStoredSession();
} catch (e) {
  errors.push(`script: ${e.message}`);
}
await ctxA.close();
await ctxB.close();

/** production bundle: socket.io-client bundled by vite build reaches the server */
async function productionBundle() {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  watch(page, 'preview');
  let acked = false;
  const gotCode = (text) => /"code":"[A-Z]{4}"/.test(text) && (acked = true);
  // socket.io starts on HTTP long-polling and upgrades to a websocket: the ack may come either way.
  page.on('websocket', (ws) => ws.on('framereceived', (f) => gotCode(String(f.payload))));
  page.on('response', (r) => r.url().includes('/socket.io/') && r.text().then(gotCode, () => {}));
  await page.goto(`${preview}/`);
  await page.waitForSelector('#truco-name', { timeout: 15000 });
  await page.fill('#truco-name', 'Prod');
  await page.mouse.click(395, 622);
  for (let i = 0; i < 50 && !acked; i++) await page.waitForTimeout(100);
  check(acked, 'production bundle: createRoom reached the server and got its room code');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${SHOTS}/online-preview-lobby.png` });
  await page.mouse.click(640, 595); // Iniciar: three bots join and the match is dealt
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${SHOTS}/online-preview-table.png` });
  await ctx.close();
}
await productionBundle();

console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no console errors');
await browser.close();
for (const c of [...children]) await stop(c);
rmSync(outDir, { recursive: true, force: true });
process.exit(errors.length ? 1 : 0);
