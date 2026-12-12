// Usage: node scripts/match-check.mjs  (dev server on :5173). Plays whole matches by always clicking the first legal option.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? 'playwright');
const SHOTS = process.env.SHOTS ?? 'shots';
const base = process.env.URL ?? 'http://localhost:5173';
const seeds = (process.env.SEEDS ?? '1,2,3').split(',').map(Number);
const browser = await chromium.launch();
const errors = [];

async function playToEnd(page, label) {
  const t0 = Date.now();
  let clicks = 0;
  while (Date.now() - t0 < 90000) {
    const st = await page.evaluate(() => {
      const t = window.__truco;
      if (window.__trucoScene === 'End') return { end: true };
      const v = t.view();
      if (!v || t.busy()) return { wait: true };
      const btns = t.dialogButtons();
      if (btns.length) return { click: [btns[0].x, btns[0].y] };
      let slot = -1;
      const hand = v.hands[0];
      for (let i = 0; i < v.handSizes[0]; i++) {
        const ok = v.legal.some((a) => (a.type === 'playBlind' && a.slot === i) || (a.type === 'play' && hand && hand[i] && a.card.rank === hand[i].rank && a.card.suit === hand[i].suit));
        if (ok) { slot = i; break; }
      }
      if (slot < 0) return { wait: true };
      const p = t.handSlots()[slot];
      return { click: [p.x, p.y] };
    });
    if (st.end) return clicks;
    if (st.click) {
      const [x, y] = st.click;
      const before = await page.evaluate(() => window.__truco.sent().length);
      await page.mouse.click(x, y);
      clicks++;
      // wait until the click registered (or a short while)
      for (let i = 0; i < 25; i++) {
        const now = await page.evaluate(() => (window.__trucoScene === 'End' ? -1 : window.__truco.sent().length));
        if (now !== before) break;
        await page.waitForTimeout(10);
      }
    } else await page.waitForTimeout(15);
  }
  throw new Error(`${label}: timeout (not at End)`);
}

for (const seed of seeds) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('console', (m) => m.type() === 'error' && errors.push(`seed ${seed}: ${m.text()}`));
  page.on('pageerror', (e) => errors.push(`seed ${seed}: ${e.message}`));
  await page.goto(`${base}/?fast=1&autostart=1&seed=${seed}`);
  await page.waitForSelector('canvas');
  await page.waitForFunction(() => window.__truco && window.__truco.view(), null, { timeout: 15000 });
  const c1 = await playToEnd(page, `seed ${seed}`);
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${SHOTS}/end-${seed}.png` });
  console.log(`seed ${seed}: reached End after ${c1} clicks`);
  // play again
  await page.mouse.click(640, 540);
  await page.waitForFunction(() => window.__trucoScene === 'Table' && window.__truco.view() && window.__truco.view().phase !== 'matchOver', null, { timeout: 10000 });
  await page.waitForTimeout(200);
  const s = await page.evaluate(() => ({ scores: window.__truco.view().scores, started: window.__truco.handsStarted(), sent: window.__truco.sent().length }));
  console.log(`seed ${seed}: restarted`, JSON.stringify(s));
  if (s.scores[0] !== 0 || s.scores[1] !== 0 || s.started !== 1 || s.sent !== 0) errors.push(`seed ${seed}: bad restart ${JSON.stringify(s)}`);
  const c2 = await playToEnd(page, `seed ${seed} (2nd)`);
  console.log(`seed ${seed}: second match reached End after ${c2} clicks`);
  if (seed === seeds[0]) {
    await page.screenshot({ path: `${SHOTS}/end-${seed}-again.png` });
    // help panel on a fresh table
    await page.mouse.click(640, 540);
    await page.waitForFunction(() => window.__trucoScene === 'Table' && window.__truco.view(), null, { timeout: 10000 });
    await page.waitForTimeout(200);
    await page.mouse.click(1186, 46);
    await page.waitForTimeout(150);
    if (!(await page.evaluate(() => window.__truco.help()))) errors.push('help did not open');
    await page.screenshot({ path: `${SHOTS}/help.png` });
    await page.mouse.click(640, 30); // blocker closes it
    await page.waitForTimeout(100);
    if (await page.evaluate(() => window.__truco.help())) errors.push('help did not close');
    const before = await page.evaluate(() => window.__truco.sent().length);
    await page.mouse.click(640, 640);
    await page.waitForTimeout(200);
    const after = await page.evaluate(() => window.__truco.sent().length);
    if (after !== before + 1) errors.push(`input blocked after help closed (${before} -> ${after})`);
    else console.log('help opens, closes, and game input works afterwards');
  }
  await page.close();
}
// menu flow without autostart
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('console', (m) => m.type() === 'error' && errors.push(`menu: ${m.text()}`));
  page.on('pageerror', (e) => errors.push(`menu: ${e.message}`));
  await page.goto(`${base}/?fast=1`);
  await page.waitForSelector('canvas');
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${SHOTS}/menu.png` });
  await page.mouse.click(640, 450);
  await page.waitForFunction(() => window.__trucoScene === 'Table' && window.__truco.view(), null, { timeout: 10000 });
  console.log('menu -> table ok');
  await page.close();
}
// individual fold: first CORRER click arms "Confirmar?", the second folds
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('console', (m) => m.type() === 'error' && errors.push(`fold: ${m.text()}`));
  page.on('pageerror', (e) => errors.push(`fold: ${e.message}`));
  await page.goto(`${base}/?fast=1&autostart=1&seed=42`);
  await page.waitForSelector('canvas');
  await page.waitForFunction(() => window.__truco?.view()?.legal.some((a) => a.type === 'fold') && !window.__truco.busy(), null, { timeout: 15000 });
  // Must match BUTTONS.run in src/layout.ts.
  const RUN_BUTTON = [90, 640];
  await page.mouse.click(...RUN_BUTTON);
  await page.waitForTimeout(100);
  const armed = await page.evaluate(() => ({ label: window.__truco.runLabel(), sent: window.__truco.sent().length }));
  if (!/confirmar/i.test(armed.label) || armed.sent !== 0) errors.push(`fold: first click did not arm (${JSON.stringify(armed)})`);
  await page.mouse.click(...RUN_BUTTON);
  await page.waitForFunction(() => window.__truco.display().folded[0], null, { timeout: 5000 }).catch(() => errors.push('fold: second click did not fold'));
  const sent = await page.evaluate(() => window.__truco.sent().map((a) => a.type));
  if (sent.join() !== 'fold') errors.push(`fold: unexpected actions ${sent}`);
  else console.log('fold: confirm then fold ok');
  await page.close();
}
console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no console errors');
await browser.close();
process.exit(errors.length ? 1 : 0);
