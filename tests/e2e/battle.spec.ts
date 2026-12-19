import { expect, test, type Page } from '@playwright/test';

type Pos = { q: number; r: number };
type State = { turn: number; units: { id: string; pos: Pos; hasActed: boolean }[] };

/** Drives the battle through real canvas clicks, using window.__BATTLE__ to find things. */
const battle = (page: Page) => {
  const toPage = async (p: { x: number; y: number }) => {
    const box = (await page.locator('canvas').boundingBox())!;
    const scale = box.width / 960;
    return { x: box.x + p.x * scale, y: box.y + p.y * scale };
  };
  const settle = () => page.waitForFunction(() => (window as any).__BATTLE__.settled());
  return {
    state: () => page.evaluate(() => (window as any).__BATTLE__.state() as State),
    command: () => page.evaluate(() => (window as any).__BATTLE__.command()),
    zoom: () => page.evaluate(() => (window as any).__BATTLE__.zoom() as number),
    button: (name: string) => page.evaluate((n) => (window as any).__BATTLE__.button(n), name),
    settle,
    clickTile: async (q: number, r: number) => {
      await settle();
      const p = await page.evaluate(([q, r]) => (window as any).__BATTLE__.tileCenter(q, r), [q, r]);
      const at = await toPage(p);
      await page.mouse.click(at.x, at.y);
    },
    clickButton: async (name: string) => {
      await settle();
      const p = await page.evaluate((n) => (window as any).__BATTLE__.button(n), name);
      expect(p, `button ${name} visible`).not.toBeNull();
      const at = await toPage(p);
      await page.mouse.click(at.x, at.y);
    },
  };
};

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => (window as any).__GAME_READY__ === true);
});

test('select -> 이동 -> pick tile -> 행동 시작 moves the character', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const b = battle(page);
  expect((await b.state()).units[0].pos).toEqual({ q: 3, r: 3 });

  // Clicking the character selects it, zooms to 150% and opens the panels.
  await b.clickTile(3, 3);
  await b.settle();
  expect(await b.command()).toEqual({ phase: 'selected', unitId: 'hero' });
  expect(await b.zoom()).toBeCloseTo(1.5);
  expect(await b.button('action-move')).toMatchObject({ enabled: true });
  await page.screenshot({ path: 'test-results/battle-selected.png' });

  // 이동 closes the panels, zooms back out and shows the range.
  await b.clickButton('action-move');
  await b.settle();
  expect(await b.command()).toMatchObject({ phase: 'targeting', action: 'move', target: null });
  expect(await b.zoom()).toBeCloseTo(1);
  expect(await b.button('action-move')).toBeNull();
  expect(await b.button('confirm')).toMatchObject({ enabled: false });

  // Picking a tile in range only marks it as the target.
  await b.clickTile(4, 3);
  expect(await b.command()).toMatchObject({ phase: 'targeting', target: { q: 4, r: 3 } });
  expect((await b.state()).units[0].pos).toEqual({ q: 3, r: 3 });
  expect(await b.button('confirm')).toMatchObject({ enabled: true });
  await page.screenshot({ path: 'test-results/battle-target.png' });

  // 행동 시작 runs it, and the turn ends as soon as the move finishes.
  await b.clickButton('confirm');
  await b.settle();
  expect((await b.state()).units[0]).toMatchObject({ pos: { q: 4, r: 3 }, hasActed: false });
  expect((await b.state()).turn).toBe(2);
  expect(await b.command()).toEqual({ phase: 'idle' });

  // There is no separate end-turn button any more.
  expect(await b.button('end-turn')).toBeNull();

  // Next turn: the character can be ordered again right away.
  await b.clickTile(4, 3);
  await b.settle();
  expect(await b.button('action-move')).toMatchObject({ enabled: true });
  await b.clickButton('action-move');
  await b.clickTile(4, 2);
  await page.keyboard.press('Enter');
  await b.settle();
  expect((await b.state()).units[0].pos).toEqual({ q: 4, r: 2 });
  expect((await b.state()).turn).toBe(3);
  expect(errors).toEqual([]);
});

test('clicking outside the range cancels the command', async ({ page }) => {
  const b = battle(page);
  await b.clickTile(3, 3);
  await b.clickButton('action-move');
  await b.clickTile(4, 3);
  await b.clickTile(7, 3); // not adjacent
  await b.settle();
  expect(await b.command()).toEqual({ phase: 'idle' });
  expect(await b.button('confirm')).toBeNull();
  expect((await b.state()).units[0].pos).toEqual({ q: 3, r: 3 });

  // Clicking empty field while selected just deselects and zooms out.
  await b.clickTile(3, 3);
  await b.clickTile(0, 0);
  await b.settle();
  expect(await b.command()).toEqual({ phase: 'idle' });
  expect(await b.zoom()).toBeCloseTo(1);
});
