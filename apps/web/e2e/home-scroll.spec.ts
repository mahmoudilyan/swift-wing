import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { scrollThrough, scrollTo } from './landing-stops.ts';
import { waitForFades } from './wait-for-fades.ts';
import { findWcagViolations } from './wcag-violations.ts';

const howItWorks = '#solutions';

test.use({ viewport: { width: 1440, height: 900 } });

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

function findHero(page: Page) {
  return page.getByRole('region', { name: 'Lead enrichment that finishes the list.' });
}

function findSheetCorner(page: Page) {
  return findHero(page)
    .getByText('Cost so far')
    .evaluate((cell) => {
      const sheet = cell.parentElement?.parentElement;
      if (!sheet) {
        throw new Error('The sheet is missing');
      }
      const { e, f } = new DOMMatrixReadOnly(getComputedStyle(sheet).transform);
      return { x: Math.round(e), y: Math.round(f) };
    });
}

function findOpacities(page: Page, text: string) {
  return findHero(page)
    .getByText(text, { exact: true })
    .evaluateAll((elements) =>
      elements.map((element) => Number(getComputedStyle(element).opacity)),
    );
}

test('the hero pulls its layers apart and back together', async ({ page }) => {
  expect((await findHero(page).boundingBox())?.height).toBe(2250);
  const message = page.getByRole('heading', { level: 1 }).locator('..');

  for (const { top, corner, waiting, crashed, resumed, opacity } of [
    { top: 0, corner: { x: 590, y: 492 }, waiting: 1, crashed: 0, resumed: 0, opacity: '1' },
    { top: 675, corner: { x: 515, y: 474 }, waiting: 0, crashed: 1, resumed: 0, opacity: '0' },
    { top: 1350, corner: { x: 440, y: 455 }, waiting: 0, crashed: 0, resumed: 1, opacity: '0' },
    { top: 0, corner: { x: 590, y: 492 }, waiting: 1, crashed: 0, resumed: 0, opacity: '1' },
  ]) {
    await scrollTo(page, top);
    await expect.poll(() => findSheetCorner(page)).toEqual(corner);
    expect(await findOpacities(page, 'Asking the second source')).toEqual([waiting]);
    expect(await findOpacities(page, 'Waiting for a worker')).toEqual([crashed, crashed]);
    expect(await findOpacities(page, 't.abara@cinderpark.example')).toEqual([resumed, resumed]);
    await expect(message).toHaveCSS('opacity', opacity);
  }
});

test('all three captions are readable when the layers are apart', async ({ page }) => {
  await scrollTo(page, 1350);

  for (const name of ['The sources', 'Your list', 'Its run history']) {
    const caption = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name }) });
    await expect(caption).toBeInViewport({ ratio: 1 });
    await expect(caption).toHaveCSS('opacity', '1');
  }
});

test('focusing the hidden hero buttons brings them back', async ({ page }) => {
  await page.getByRole('navigation', { name: 'Footer' }).getByRole('link').first().focus();
  await scrollTo(page, 1350);
  const start = page.getByRole('link', { name: 'Start enriching' }).first();
  const source = page.getByRole('link', { name: 'View the source' }).first();
  await expect(start.locator('../..')).toHaveCSS('opacity', '0');

  await source.focus();
  await page.keyboard.press('Shift+Tab');

  await expect(start).toBeFocused();
  await expect(start.locator('../..')).toHaveCSS('opacity', '1');
  await expect(start).toBeInViewport({ ratio: 1 });
  await expect(start).toHaveCSS('outline-style', 'solid');
});

test('focusing a hero button while the message fades brings it back', async ({ page }) => {
  const start = page.getByRole('link', { name: 'Start enriching' }).first();
  await scrollTo(page, 250);
  await expect(start.locator('../..')).toHaveCSS('opacity', /^0\.0/);

  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Sign in' })
    .focus();
  await page.keyboard.press('Tab');

  await expect(start).toBeFocused();
  await expect(start.locator('../..')).toHaveCSS('opacity', '1');
});

test('Back returns to the place a section link was followed from', async ({ page }) => {
  const links = page.getByRole('navigation', { name: 'Footer' });
  const findTop = () => page.evaluate(() => Math.round(window.scrollY));

  await links.getByRole('link', { name: 'Features' }).click();
  await expect(page).toHaveURL(/#features$/);
  await expect.poll(findTop).toBe(2250);
  await links.getByRole('link', { name: 'Solutions' }).click();
  await expect(page).toHaveURL(/#solutions$/);
  await expect(page.locator(howItWorks)).toHaveAttribute('data-stop', '0');
  await scrollThrough(page, howItWorks, 0.6);

  await page.goBack();
  await expect(page).toHaveURL(/#features$/);
  await expect(page.getByRole('contentinfo')).toBeInViewport();
});

test('after a section link, Tab moves on from that section', async ({ page }) => {
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Solutions' })
    .press('Enter');
  await expect(page).toHaveURL(/#solutions$/);
  await expect(page.locator(howItWorks)).toBeInViewport();

  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Start enriching' }).last()).toBeFocused();
});

test('a visitor can widen the text spacing without losing rows', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 680 });
  await page.addStyleTag({
    content:
      '* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }',
  });
  await expect(page.locator('#solutions h2')).toHaveCSS('letter-spacing', /^[4-9]/);

  await page.getByRole('row').last().scrollIntoViewIfNeeded();
  await scrollThrough(page, howItWorks, 1.2);
  await expect(page.locator(howItWorks)).toHaveAttribute('data-stop', '3');
  await expect(page.getByRole('row').last()).toBeInViewport({ ratio: 1 });
});

test('how it works fills its table step by step, both ways', async ({ page }) => {
  const section = page.locator(howItWorks);
  const table = page.getByRole('table', { name: 'Six sample leads after a run' });
  const finishedTable = await table.ariaSnapshot();
  const visibility = (text: string, row: number) =>
    table
      .getByRole('row')
      .nth(row)
      .getByText(text, { exact: true })
      .evaluate((element) => Number(getComputedStyle(element).opacity));
  const stops = [
    { stop: '0', step: 'Drop in a list', email: 0, asking: 0, lastEmail: 0, outcome: 0 },
    { stop: '1', step: 'Pick what to find', email: 0, asking: 0, lastEmail: 0, outcome: 0 },
    { stop: '2', step: 'Get the answers', email: 1, asking: 1, lastEmail: 0, outcome: 0 },
    { stop: '3', step: 'Walk away', email: 1, asking: 0, lastEmail: 1, outcome: 1 },
  ] as const;

  expect(finishedTable.match(/- row /g)).toHaveLength(7);
  for (const index of [0, 1, 2, 3, 2, 1, 0] as const) {
    const { stop, step, email, asking, lastEmail, outcome } = stops[index];
    await scrollThrough(page, howItWorks, index * 0.25 + 0.05);
    await expect(section).toHaveAttribute('data-stop', stop);
    await waitForFades(page);

    expect(await visibility('j.whitlock@alderrowe.example', 1)).toBe(email);
    expect(await visibility('Asking the second', 4)).toBe(asking);
    expect(await visibility('e.lind@lindqvist.example', 6)).toBe(lastEmail);
    expect(await visibility('Finished', 1)).toBe(outcome);
    await expect(
      page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: step }) }),
    ).toHaveCSS('background-color', 'rgb(255, 184, 107)');
    expect(await table.ariaSnapshot()).toBe(finishedTable);
  }
});

for (const { width, height } of [
  { width: 1200, height: 680 },
  { width: 1280, height: 720 },
]) {
  test(`the pinned sections fit in a ${width}x${height} window`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await scrollThrough(page, howItWorks, 1);
    await expect(page.locator(howItWorks)).toHaveAttribute('data-stop', '3');
    await expect(page.getByRole('row').last()).toBeInViewport({ ratio: 1 });

    await scrollTo(page, height * 1.5);
    await expect(
      page.getByText('Every step is saved as it happens, so a crashed run picks up'),
    ).toBeInViewport({ ratio: 1 });
  });
}

test('an address of a section opens at its first stop', async ({ page }) => {
  await page.goto('/sign-in');
  await page.goto('/#solutions');

  await expect(page.locator(howItWorks)).toHaveAttribute('data-stop', '0');
  await expect(page.getByRole('heading', { name: 'Watch a list finish itself' })).toBeInViewport();
});

test('asking for less motion releases both sections without a reload', async ({ page }) => {
  await scrollTo(page, 675);
  const hero = findHero(page);
  await expect(hero).toHaveAttribute('data-stop', '1');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(hero).not.toHaveAttribute('data-stop');
  await expect(hero).not.toHaveAttribute('style', /scroll-progress/);
  await expect(hero.locator('> div')).toHaveCSS('position', 'static');
});

test('every hero stop meets WCAG 2.2 AA', async ({ page }) => {
  for (const top of [0, 675, 1350]) {
    await scrollTo(page, top);
    await waitForFades(page);
    expect(await findWcagViolations(page)).toEqual([]);
  }
});

test('every step of how it works meets WCAG 2.2 AA', async ({ page }) => {
  for (const progress of [0.05, 0.3, 0.55, 0.8]) {
    await scrollThrough(page, howItWorks, progress);
    await waitForFades(page);
    expect(await findWcagViolations(page)).toEqual([]);
  }
});
