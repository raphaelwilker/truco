// Usage: node scripts/screenshot.mjs [out.png]  (dev server must be running on :5173)
// PLAYWRIGHT_MODULE overrides the module path; otherwise resolved from NODE_PATH-style globals.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? 'playwright');
const out = process.argv[2] ?? 'boot.png';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
page.on('console', (m) => m.type() === 'error' && console.error('console:', m.text()));
page.on('pageerror', (e) => console.error('pageerror:', e.message));
await page.goto(process.env.URL ?? 'http://localhost:5173');
await page.waitForSelector('canvas');
await page.waitForTimeout(1500);
await page.screenshot({ path: out });
await browser.close();
