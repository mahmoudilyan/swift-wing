import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';

export async function scrollTo(page: Page, top: number) {
  await page.evaluate((offset) => {
    window.scrollTo({ top: offset, behavior: 'instant' });
  }, top);
}

export async function scrollThrough(page: Page, section: string, progress: number) {
  const top = await page.locator(section).evaluate((element, share) => {
    const { top: start, height } = element.getBoundingClientRect();
    return Math.ceil(window.scrollY + start + (height - window.innerHeight) * share);
  }, progress);
  await scrollTo(page, top);
}

export async function waitForFades(page: Page) {
  await page.evaluate(async () => {
    await new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(resolve));
    });
    await Promise.allSettled(document.getAnimations().map(({ finished }) => finished));
  });
}

const pinCondition =
  '(min-width: 75em) and (min-height: 42.5em) and (prefers-reduced-motion: no-preference)';

export async function waitForLanding(page: Page) {
  if (await page.evaluate((condition) => window.matchMedia(condition).matches, pinCondition)) {
    await expect(page.locator('#solutions')).toHaveAttribute('data-stop', '0');
  }
  await waitForFades(page);
}
