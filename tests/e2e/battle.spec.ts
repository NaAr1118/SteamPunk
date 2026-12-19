import { expect, test, type Page } from '@playwright/test';

type Pos = { q: number; r: number };
type State = { turn: number; units: { id: string; pos: Pos; hp: number }[] };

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
    outcome: () => page.evaluate(() => (window as any).__BATTLE__.outcome() as string),
    unit: async (id: string) => (await page.evaluate(() => (window as any).__BATTLE__.state() as State)).units.find((u) => u.id === id),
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

test('select -> 이동 -> pick tile -> 전투 시작: player and enemy move at the same time', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const b = battle(page);
  expect(await b.unit('hero')).toMatchObject({ pos: { q: 3, r: 3 }, hp: 10 });
  expect(await b.unit('automaton')).toMatchObject({ pos: { q: 7, r: 3 }, hp: 10 });

  // Clicking the character selects it, zooms to 150% and opens the panels.
  await b.clickTile(3, 3);
  await b.settle();
  expect(await b.command()).toEqual({ phase: 'selected', unitId: 'hero' });
  expect(await b.zoom()).toBeCloseTo(1.5);
  expect(await b.button('action-move')).toMatchObject({ enabled: true });
  // The enemy is 4 tiles away: out of attack range.
  expect(await b.button('action-attack')).toMatchObject({ enabled: false });

  // 이동 closes the panels, zooms back out and shows the range.
  await b.clickButton('action-move');
  await b.settle();
  expect(await b.command()).toMatchObject({ phase: 'targeting', action: 'move', target: null });
  expect(await b.zoom()).toBeCloseTo(1);
  expect(await b.button('start-combat')).toMatchObject({ enabled: false });

  await b.clickTile(4, 3);
  expect(await b.command()).toMatchObject({ phase: 'targeting', target: { q: 4, r: 3 } });
  expect(await b.button('start-combat')).toMatchObject({ enabled: true });

  // 전투 시작: both move together, then the next turn starts.
  await b.clickButton('start-combat');
  await b.settle();
  expect(await b.unit('hero')).toMatchObject({ pos: { q: 4, r: 3 } });
  expect(await b.unit('automaton')).toMatchObject({ pos: { q: 6, r: 3 } });
  expect((await b.state()).turn).toBe(2);
  expect(errors).toEqual([]);
});

test('attack deals 5 damage; enemies attack back at the same time', async ({ page }) => {
  const b = battle(page);
  // Turn 1: close in (enemy closes in too).
  await b.clickTile(3, 3);
  await b.clickButton('action-move');
  await b.clickTile(4, 3);
  await b.clickButton('start-combat');

  // Turn 2: the enemy is 2 tiles away. Attack it.
  await b.clickTile(4, 3);
  await b.settle();
  expect(await b.button('action-attack')).toMatchObject({ enabled: true });
  await b.clickButton('action-attack');
  await b.clickTile(5, 3); // empty tile inside the range: ignored
  expect(await b.command()).toMatchObject({ phase: 'targeting', action: 'attack', target: null });
  await b.clickTile(6, 3);
  expect(await b.command()).toMatchObject({ target: { q: 6, r: 3 } });
  await page.screenshot({ path: 'test-results/battle-attack-target.png' });
  await b.clickButton('start-combat');
  await b.settle();
  expect(await b.unit('hero')).toMatchObject({ hp: 5 });
  expect(await b.unit('automaton')).toMatchObject({ hp: 5 });
  expect((await b.state()).turn).toBe(3);

  // Turn 3: both attack again and fall together.
  await b.clickTile(4, 3);
  await b.clickButton('action-attack');
  await b.clickTile(6, 3);
  await page.keyboard.press('Enter');
  await b.settle();
  expect((await b.state()).units).toEqual([]);
  expect(await b.outcome()).toBe('draw');
  await page.screenshot({ path: 'test-results/battle-result.png' });

  // 다시 하기 restarts the battle.
  await b.clickButton('restart');
  await page.waitForFunction(() => (window as any).__BATTLE__.state().turn === 1 && (window as any).__BATTLE__.state().units.length === 2);
  expect(await b.outcome()).toBe('ongoing');
});

test('clicking outside the range cancels the command', async ({ page }) => {
  const b = battle(page);
  await b.clickTile(3, 3);
  await b.clickButton('action-move');
  await b.clickTile(4, 3);
  await b.clickTile(7, 1); // not adjacent
  await b.settle();
  expect(await b.command()).toEqual({ phase: 'idle' });
  expect(await b.button('start-combat')).toBeNull();
  expect(await b.unit('hero')).toMatchObject({ pos: { q: 3, r: 3 } });

  // Clicking empty field while selected just deselects and zooms out.
  await b.clickTile(3, 3);
  await b.clickTile(0, 0);
  await b.settle();
  expect(await b.command()).toEqual({ phase: 'idle' });
  expect(await b.zoom()).toBeCloseTo(1);
});
