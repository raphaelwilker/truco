// Usage: node scripts/anim-check.mjs  (dev server on :5173). Writes frames to $SHOTS (default ./shots).
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? 'playwright');
const SHOTS = process.env.SHOTS ?? 'shots';
const base = process.env.URL ?? 'http://localhost:5173';
const browser = await chromium.launch();
const errors = [];
async function open(q) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}/?${q}`);
  await page.waitForSelector('canvas');
  await page.waitForFunction(() => window.__truco && window.__truco.view() && !window.__truco.busy(), null, { timeout: 15000 });
  return page;
}
// canvas click on the first card of seat 0 (stage coords == viewport coords at 1280x720)
const firstCard = async (page) => {
  const v = await page.evaluate(() => window.__truco.view());
  return { x: 640 - 110, y: 640 + 4 * 1, n: v.hands[0].length };
};

// (1) three frames during the flight
{
  const page = await open('seed=42');
  const c = await firstCard(page);
  // screenshots are slow (~0.5s), so slow the tween clock to 5% while capturing
  await page.evaluate(() => window.__truco.slow(0.05));
  await page.mouse.click(c.x, c.y);
  const t0 = Date.now();
  const marks = [0, 2400, 8000]; // real ms; at 5% speed = 0, 120, 400 ms of animation time
  for (let i = 0; i < 3; i++) {
    const wait = marks[i] - (Date.now() - t0);
    if (wait > 0) await page.waitForTimeout(wait);
    await page.screenshot({ path: `${SHOTS}/anim-${i + 1}.png` });
    console.log('frame', i + 1, 'real', Date.now() - t0, 'ms', JSON.stringify(await page.evaluate(() => window.__truco.tableSprites())));
  }
  await page.close();
}
// (2) double click
{
  const page = await open('seed=42');
  const c = await firstCard(page);
  await page.mouse.dblclick(c.x, c.y);
  await page.mouse.click(c.x, c.y);
  await page.waitForTimeout(300);
  const r = await page.evaluate(() => ({ sent: window.__truco.sent(), hand0: window.__truco.display().hands[0].size }));
  console.log('double click ->', JSON.stringify(r));
  if (r.sent.length !== 1 || r.hand0 !== 2) errors.push('double click sent ' + r.sent.length + ' hand0 ' + r.hand0);
  await page.close();
}
// (3) fast mode: play to the next hand
{
  const page = await open('seed=42&fast=1');
  let hands = 0, last = -1;
  const starts = [];
  for (let i = 0; i < 400 && hands < 2; i++) {
    const info = await page.evaluate(() => {
      const t = window.__truco, v = t.view();
      return { busy: t.busy(), n: v.legal.length, vira: JSON.stringify(v.vira), scores: v.scores, stake: v.stake, phase: v.phase, d: t.display() };
    });
    if (info.vira !== last) { last = info.vira; hands++; starts.push(info); }
    if (!info.busy) {
      const ok = await page.evaluate(() => { const v = window.__truco.view(); const i = v.legal.findIndex(a => a.type === 'play' || a.type === 'playBlind'); if (i < 0) return false; window.__truco.clickSlot(0); return true; });
      void ok;
    }
    await page.waitForTimeout(40);
  }
  const fin = await page.evaluate(() => ({ v: window.__truco.view(), d: window.__truco.display() }));
  console.log('hands started:', hands, 'view scores', fin.v.scores, 'stake', fin.v.stake, '| display scores', fin.d.scores, 'stake', fin.d.stake, 'phase', fin.v.phase);
  console.log('sent actions', await page.evaluate(() => window.__truco.sent().length));
  await page.screenshot({ path: `${SHOTS}/fast-end.png` });
  if (hands < 2) errors.push('never reached next hand');
}
console.log(errors.length ? 'ERRORS: ' + errors.join(' | ') : 'no console errors');
await browser.close();
process.exit(errors.length ? 1 : 0);
