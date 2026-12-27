import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { findWcagViolations } from './wcag-violations.ts';

const widths = [320, 390, 768, 1024, 1200, 1440, 1920];

function findOverlaps(page: Page) {
  return page.evaluate(() => {
    const isShown = (element: Element | null): boolean =>
      element === null ||
      (element.getAttribute('aria-hidden') !== 'true' &&
        element.getBoundingClientRect().width > 1 &&
        isShown(element.parentElement));
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const pieces: { text: string; box: DOMRect }[] = [];
    const findLetters = ({ x, y, width, height }: DOMRect) =>
      new DOMRect(x, y + height / 4, width, height / 2);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const text = node.textContent?.trim() ?? '';
      if (text !== '' && isShown(node.parentElement)) {
        const range = document.createRange();
        range.selectNodeContents(node);
        pieces.push(
          ...Array.from(range.getClientRects(), (box) => ({ text, box: findLetters(box) })),
        );
      }
    }
    return pieces.flatMap(({ text, box }, index) =>
      pieces
        .slice(index + 1)
        .filter(
          (other) =>
            Math.min(box.right, other.box.right) - Math.max(box.left, other.box.left) > 1 &&
            Math.min(box.bottom, other.box.bottom) - Math.max(box.top, other.box.top) > 1,
        )
        .map((other) => `${text} / ${other.text}`),
    );
  });
}

async function expectStillPage(page: Page) {
  const hero = page.getByRole('region', { name: 'Lead enrichment that finishes the list.' });
  await expect(hero.locator('> div')).toHaveCSS('position', 'static');
  await expect(page.locator('#solutions > div')).toHaveCSS('position', 'static');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(hero.getByText('Resumed, matched').locator('..')).toHaveCSS('opacity', '1');
  await expect(page.getByText('e.lind@lindqvist.example')).toHaveCount(1);
  await expect(page.getByText('Crashed, then resumed')).toHaveCSS('opacity', '1');
}

test.describe('with reduced motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  test('shows the finished run without pinning', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expectStillPage(page);
  });

  test('fits every width without overlapping text', async ({ page }) => {
    await page.goto('/');
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      const excess = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(excess, `${width}px`).toBe(0);
      expect(await findOverlaps(page), `${width}px`).toEqual([]);
    }
  });

  for (const width of [320, 1440]) {
    test(`has no WCAG 2.2 AA violations at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      expect(await findWcagViolations(page)).toEqual([]);
    });
  }

  test('looks the same in light and dark', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await page.evaluate(() => document.fonts.ready);
    await page.emulateMedia({ colorScheme: 'light' });
    const light = await page.screenshot({ fullPage: true });
    await page.emulateMedia({ colorScheme: 'dark' });
    const dark = await page.screenshot({ fullPage: true });

    expect(dark.equals(light)).toBe(true);
  });
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('shows the finished run and working links', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expectStillPage(page);

    await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'Solutions' })
      .click();
    await expect(
      page.getByRole('heading', { name: 'Watch a list finish itself' }),
    ).toBeInViewport();
    await page.getByRole('link', { name: 'Start enriching' }).last().click();
    await expect(page).toHaveURL((url) => url.pathname === '/sign-up');
  });
});
