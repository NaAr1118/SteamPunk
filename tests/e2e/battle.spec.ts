import { expect, test, type Page } from '@playwright/test';

type State = { turn: number; units: { id: string; pos: { q: number; r: number }; hasActed: boolean }[] };

const battle = (page: Page) => ({
  state: () => page.evaluate(() => (window as any).__BATTLE__.state() as State),
  /** Clicks the center of tile (q, r), converting game pixels to page pixels. */
  clickTile: async (q: number, r: number) => {
    const box = (await page.locator('canvas').boundingBox())!;
    const p = await page.evaluate(([q, r]) => (window as any).__BATTLE__.tileCenter(q, r), [q, r]);
    const scale = box.width / 960;
    await page.mouse.click(box.x + p.x * scale, box.y + p.y * scale);
  },
});

test('character moves to an adjacent tile once per turn', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.waitForFunction(() => (window as any).__GAME_READY__ === true);
  const b = battle(page);

  const start = (await b.state()).units[0].pos;
  expect(start).toEqual({ q: 3, r: 3 });

  // Select the character, then click the tile to its east.
  await b.clickTile(start.q, start.r);
  expect(await page.evaluate(() => (window as any).__BATTLE__.selectedUnitId())).toBe('hero');
  await b.clickTile(start.q + 1, start.r);
  await expect.poll(async () => (await b.state()).units[0]).toMatchObject({ pos: { q: 4, r: 3 }, hasActed: true });
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'test-results/battle-moved.png' });

  // Already acted: a second move this turn is refused.
  await b.clickTile(4, 3);
  await b.clickTile(5, 3);
  expect((await b.state()).units[0].pos).toEqual({ q: 4, r: 3 });

  // Non-adjacent tiles are not valid targets even after the turn ends.
  // End the turn with the button (top right), then once more with the Space key.
  const box = (await page.locator('canvas').boundingBox())!;
  const scale = box.width / 960;
  await page.mouse.click(box.x + 870 * scale, box.y + 34 * scale);
  expect((await b.state()).turn).toBe(2);
  await page.keyboard.press('Space');
  expect((await b.state()).turn).toBe(3);
  await b.clickTile(4, 3);
  await b.clickTile(6, 3);
  expect((await b.state()).units[0].pos).toEqual({ q: 4, r: 3 });
  await b.clickTile(4, 3);
  await b.clickTile(4, 2);
  await expect.poll(async () => (await b.state()).units[0].pos).toEqual({ q: 4, r: 2 });

  expect(errors).toEqual([]);
});
