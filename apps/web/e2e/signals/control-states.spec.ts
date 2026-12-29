import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../leads/open-leads.ts';
import { answerSignals } from './example-signals.ts';
import { createOptions } from '../../tests/signal-example.ts';

const readToken = (page: Page, token: string) =>
  page.evaluate((name) => {
    const probe = document.createElement('i');
    probe.style.color = `var(--sw-${name})`;
    document.body.append(probe);
    const { color } = getComputedStyle(probe);
    probe.remove();
    return color;
  }, token);

async function expectFill(target: Locator, token: string) {
  await expect(target).toHaveCSS('background-color', await readToken(target.page(), token));
}

test('controls answer to the pointer as they are designed', async ({ open, page }) => {
  await open(answerSignals(), '/signals/tracked');
  const switchOf = (isOn: boolean) =>
    page
      .getByRole('row')
      .getByRole('switch', { checked: isOn })
      .first()
      .locator('xpath=following-sibling::*[1]');
  await switchOf(true).hover();
  await expectFill(switchOf(true), 'color-ink-soft');
  await switchOf(false).hover();
  await expectFill(switchOf(false), 'state-pressed');
  const otherView = page.locator('label', { hasText: /^What happened$/ });
  await otherView.hover();
  await expectFill(otherView, 'state-pressed');
  await page.getByRole('button', { name: 'Filter' }).click();
  const choice = page.getByRole('dialog').locator('label').first();
  await choice.hover();
  await expectFill(choice, 'state-pressed');
});

test('fields and what is always ticked look as they are designed', async ({ open, page }) => {
  await open(
    answerSignals({ 'GET /signals/options': { body: createOptions() } }),
    '/signals/new/page',
  );
  const field = page.getByLabel('Page address contains');
  await field.hover();
  await expectFill(field, 'state-hover');
  await page.goto('/settings/website-script');
  await expectFill(
    page.getByRole('checkbox', { name: 'Which pages are read, and for how long' }),
    'state-disabled',
  );
});
