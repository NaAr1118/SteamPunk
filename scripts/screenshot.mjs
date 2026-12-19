// Takes a screenshot of the running game (npm run preview must be serving it).
// Usage: npm run screenshot -- [url] [out.png] [waitMs]
import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';

const [url = 'http://localhost:4173', out = 'screenshots/game.png', wait = '1500'] = process.argv.slice(2);
const cloudChromium = '/opt/pw-browsers/chromium';
const browser = await chromium.launch({
  executablePath: existsSync(cloudChromium) ? cloudChromium : undefined,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
page.on('console', (m) => console.log(`[browser:${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => console.log(`[pageerror] ${e.message}`));
await page.goto(url);
await page.waitForFunction(() => window.__GAME_READY__ === true, null, { timeout: 15000 });
await page.waitForTimeout(Number(wait));
await page.screenshot({ path: out });
await browser.close();
console.log(`saved ${out}`);
