import type { Locator, Page } from '@playwright/test';

type RuleChange = {
  field?: string;
  comparison?: string;
  values?: readonly string[];
  from?: string;
  to?: string;
};

async function pick(page: Page, field: Locator, option: string) {
  await field.click();
  await page.getByRole('option', { name: option, exact: true }).click();
}

export async function editRule(page: Page, rule: Locator, change: RuleChange) {
  const { comparison, field, from, to, values = [] } = change;
  if (field !== undefined) {
    await pick(page, rule.getByRole('combobox', { name: 'Field' }), field);
  }
  if (comparison !== undefined) {
    await pick(page, rule.getByRole('combobox', { name: 'Comparison' }), comparison);
  }
  const entry = rule.getByLabel('Values', { exact: true });
  for (const value of values) {
    await entry.fill(value);
    await entry.press('Enter');
  }
  if (from !== undefined) {
    await rule.getByRole('textbox', { name: 'Smallest size' }).fill(from);
  }
  if (to !== undefined) {
    await rule.getByRole('textbox', { name: 'Largest size' }).fill(to);
  }
}

export function findRule(page: Page, number: number) {
  return page.getByRole('group', { name: new RegExp(`^Rule ${number}, `) });
}

export function findMatches(page: Page) {
  return page.getByRole('region', { name: 'Who matches' }).getByRole('status');
}
