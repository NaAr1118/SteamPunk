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
