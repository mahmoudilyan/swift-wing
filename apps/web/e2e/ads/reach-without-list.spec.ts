import { findOverflow } from '../find-overflow.ts';
import { findWcagViolations } from '../wcag-violations.ts';
import { expect, test, wide } from './open-ads.ts';

test('the steps to reach people without a list open and close with the keyboard', async ({
  page,
  openScenario,
}) => {
  test.slow();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize(wide);
  const { listIds } = await openScenario({ accounts: ['meta'] });
  await page.goto(`/ads/new?list=${listIds['Food producers, DACH']}`);
  const box = page.getByRole('region', { name: 'Reach them without a list' });
  await expect(box).toContainText('for people in the United States who run a business or a page');
  const button = box.getByRole('button', { name: /^(Show|Hide) the steps$/ });
  const steps = box.getByRole('list', { name: 'Steps to make the ad' });
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await expect(steps).toHaveCount(0);
  await page.getByRole('link', { name: /^Why these rules\?/ }).focus();
  await page.keyboard.press('Tab');
  await expect(button).toBeFocused();

  for (const width of [wide.width, 390, 320]) {
    await page.setViewportSize({ width, height: 2400 });
    await expect(button).toHaveAccessibleName('Show the steps');
    expect(await findWcagViolations(page), `closed, ${width} px`).toEqual([]);
    await page.keyboard.press('Enter');
    await expect(steps.getByRole('listitem')).toHaveCount(6);
    await expect(button).toHaveAccessibleName('Hide the steps');
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    await expect(button).toBeFocused();
    expect(await findWcagViolations(page), `open, ${width} px`).toEqual([]);
    expect(await findOverflow(page), `open, ${width} px`).toBe(0);
    await page.keyboard.press('Space');
    await expect(steps).toHaveCount(0);
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await expect(button).toBeFocused();
  }
});
