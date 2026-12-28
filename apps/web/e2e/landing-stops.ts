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
