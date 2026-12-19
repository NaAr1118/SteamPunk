import { expect, test } from '@playwright/test';

test('game boots, renders a canvas and logs no errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  await page.goto('/');
  await page.waitForFunction(() => (window as any).__GAME_READY__ === true);
  await expect(page.locator('canvas')).toBeVisible();
  await page.screenshot({ path: 'test-results/smoke.png' });
  expect(errors).toEqual([]);
});

test('shows the build version in the bottom-left corner', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => (window as any).__GAME_READY__ === true);
  const label = await page.evaluate(() => {
    const game = (window as any).__GAME__;
    const t = game.scene.getScene('VersionOverlay').children.getByName('version-label');
    return { text: t.text, x: t.x, y: t.y, alpha: t.alpha, height: game.scale.height };
  });
  expect(label.text).toMatch(/^v\d+\.\d+\.\d+ · [0-9a-f]{7} · \d{2}-\d{2} \d{2}:\d{2} KST$/);
  expect(label.x).toBeLessThan(40);
  expect(label.y).toBeGreaterThan(label.height - 40);
  expect(label.alpha).toBeLessThan(1);
  expect(await page.evaluate(() => (window as any).__VERSION__)).toBe(label.text);
});
