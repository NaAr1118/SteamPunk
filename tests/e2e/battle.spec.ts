import { expect, test, type Page } from '@playwright/test';

type Pos = { q: number; r: number };
type State = { turn: number; phase: number; units: { id: string; pos: Pos; hp: number; charge: unknown }[] };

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
    orders: () => page.evaluate(() => (window as any).__BATTLE__.orders()),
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

// Starting positions (axial q, r).
const P = { medic: [1, 1], brawler: [1, 2], gunner: [0, 3], marker: [0, 4] } as const;

test('four kinds on each side; give orders to several characters, then 전투 시작 runs them all', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const b = battle(page);
  const units = (await b.state()).units;
  expect(units.filter((u) => u.id.startsWith('p-'))).toHaveLength(4);
  expect(units.filter((u) => u.id.startsWith('e-'))).toHaveLength(4);
  const enemiesBefore = units.filter((u) => u.id.startsWith('e-')).map((u) => u.pos);

  // 전투 시작 is shown but disabled until at least one order is given.
  expect(await b.button('start-combat')).toMatchObject({ enabled: false });

  // 사수: select (zooms + panels), no enemy in range yet, so 공격 is disabled. Order a move.
  await b.clickTile(...P.gunner);
  await b.settle();
  expect(await b.zoom()).toBeCloseTo(1.5);
  expect(await b.button('action-attack')).toMatchObject({ enabled: false });
  await b.clickButton('action-move');
  await b.settle();
  expect(await b.zoom()).toBeCloseTo(1);
  await b.clickTile(1, 3);
  expect(await b.command()).toEqual({ mode: 'idle' });
  expect(await b.orders()).toEqual([{ type: 'move', unitId: 'p-gunner', to: { q: 1, r: 3 } }]);
  expect(await b.button('start-combat')).toMatchObject({ enabled: true });

  // 투사 has 이동, 도약 and 베기.
  await b.clickTile(...P.brawler);
  await b.settle();
  expect(await b.button('action-cleave')).toMatchObject({ enabled: true });
  expect(await b.button('action-leap')).toMatchObject({ enabled: true });
  expect(await b.button('action-attack')).toBeNull();
  await b.clickButton('action-move');
  await b.clickTile(2, 2);
  expect(await b.orders()).toHaveLength(2);
  await page.screenshot({ path: 'test-results/battle-orders.png' });

  await b.clickButton('start-combat');
  await b.settle();
  // One phase passed: turn 1, phase 2.
  expect(await b.state()).toMatchObject({ turn: 1, phase: 2 });
  expect(await b.unit('p-gunner')).toMatchObject({ pos: { q: 1, r: 3 } });
  expect(await b.unit('p-brawler')).toMatchObject({ pos: { q: 2, r: 2 } });
  // Characters without orders stay put; enemies acted in the same turn.
  expect(await b.unit('p-medic')).toMatchObject({ pos: { q: 1, r: 1 } });
  const enemiesAfter = (await b.state()).units.filter((u) => u.id.startsWith('e-')).map((u) => u.pos);
  expect(enemiesAfter).not.toEqual(enemiesBefore);
  expect(await b.orders()).toEqual([]);
  expect(errors).toEqual([]);
});

test('표식, 치유 and 베기 orders; an order can be replaced', async ({ page }) => {
  const b = battle(page);

  await b.clickTile(...P.marker);
  await b.clickButton('action-mark');
  await b.clickTile(2, 4);
  expect(await b.orders()).toEqual([{ type: 'mark', unitId: 'p-marker', center: { q: 2, r: 4 } }]);

  await b.clickTile(...P.medic);
  await b.clickButton('action-heal');
  await b.clickTile(...P.medic); // heal itself
  await b.clickTile(...P.brawler);
  await b.clickButton('action-cleave');
  await b.clickTile(2, 2);
  expect(await b.orders()).toContainEqual({ type: 'heal', unitId: 'p-medic', targetId: 'p-medic' });
  expect(await b.orders()).toContainEqual({ type: 'cleave', unitId: 'p-brawler', toward: { q: 2, r: 2 } });

  // Picking another action replaces the marker's order.
  await b.clickTile(...P.marker);
  await b.clickButton('action-move');
  await b.clickTile(1, 4);
  const orders = await b.orders();
  expect(orders).toHaveLength(3);
  expect(orders).toContainEqual({ type: 'move', unitId: 'p-marker', to: { q: 1, r: 4 } });
});

test('clicking outside the range cancels the command', async ({ page }) => {
  const b = battle(page);
  await b.clickTile(...P.gunner);
  await b.clickButton('action-move');
  await b.clickTile(5, 3); // not adjacent
  await b.settle();
  expect(await b.command()).toEqual({ mode: 'idle' });
  expect(await b.orders()).toEqual([]);

  // Clicking empty field while selected just deselects and zooms out.
  await b.clickTile(...P.gunner);
  await b.clickTile(2, 3);
  await b.settle();
  expect(await b.command()).toEqual({ mode: 'idle' });
  expect(await b.zoom()).toBeCloseTo(1);
});

test('moving into an occupied tile: follows a unit that leaves, collides with one that stays', async ({ page }) => {
  const b = battle(page);
  const order = async (unit: readonly [number, number], to: readonly [number, number]) => {
    await b.clickTile(...unit);
    await b.clickButton('action-move');
    await b.clickTile(...to);
  };
  await order(P.brawler, [2, 2]); // steps forward
  await order(P.medic, P.brawler); // follows into the brawler's tile
  await order(P.gunner, P.marker); // the marker stays: collision
  expect(await b.orders()).toHaveLength(3);
  await b.clickButton('start-combat');
  await b.settle();
  expect(await b.unit('p-brawler')).toMatchObject({ pos: { q: 2, r: 2 } });
  expect(await b.unit('p-medic')).toMatchObject({ pos: { q: 1, r: 2 } });
  expect(await b.unit('p-gunner')).toMatchObject({ pos: { q: 0, r: 3 }, hp: 9 });
  expect(await b.unit('p-marker')).toMatchObject({ pos: { q: 0, r: 4 }, hp: 9 });
});

test('도약 waits one phase: the unit takes no orders meanwhile, then lands', async ({ page }) => {
  const b = battle(page);
  await b.clickTile(...P.brawler);
  await b.clickButton('action-leap');
  await b.clickTile(3, 2); // 2 tiles east
  expect(await b.orders()).toEqual([{ type: 'leap', unitId: 'p-brawler', to: { q: 3, r: 2 } }]);
  await b.clickButton('start-combat');
  await b.settle();

  // Phase 2: still on its tile, waiting.
  expect(await b.state()).toMatchObject({ turn: 1, phase: 2 });
  expect(await b.unit('p-brawler')).toMatchObject({ pos: { q: 1, r: 2 }, charge: { wait: 1 } });
  await b.clickTile(...P.brawler);
  await b.settle();
  expect(await b.button('action-move')).toMatchObject({ enabled: false });
  await b.clickTile(2, 3); // deselect
  await page.screenshot({ path: 'test-results/battle-leap-waiting.png' });

  // 전투 시작 works without new orders while a delayed action is due.
  expect(await b.button('start-combat')).toMatchObject({ enabled: true });
  await b.clickButton('start-combat');
  await b.settle();
  expect(await b.state()).toMatchObject({ turn: 1, phase: 3 });
  expect(await b.unit('p-brawler')).toMatchObject({ pos: { q: 3, r: 2 }, charge: null });
});
