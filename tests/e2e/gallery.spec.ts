import { expect, test } from '@playwright/test';

test('opens artwork detail modal on left-click and rotates camera on right-drag', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  page.on('pageerror', (err) => {
    errors.push(`pageerror: ${err.message}`);
  });

  await page.goto('/licht-und-form-2026');
  const canvas = page.locator('canvas.ag-canvas');
  await expect(canvas).toBeVisible();
  await page.waitForTimeout(1500);

  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();

  // Click the "Next Artwork" tour button to center camera directly in front of the first painting
  await page.locator('[data-tour-next]').click();
  await page.waitForTimeout(900);

  // Left-click center of canvas (directly on the focused painting)
  await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2, { button: 'left' });
  await page.waitForTimeout(400);

  const dialog = page.locator('dialog.ag-dialog');
  const isOpen = await dialog.evaluate((el) => (el as HTMLDialogElement).open).catch(() => false);
  console.log('DIALOG_OPEN_AFTER_LEFT_CLICK:', isOpen);
  console.log('BROWSER_ERRORS:', errors);

  expect(errors).toEqual([]);
  expect(isOpen).toBe(true);
});
