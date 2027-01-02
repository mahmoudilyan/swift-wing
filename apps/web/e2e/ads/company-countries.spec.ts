import type { Page } from '@playwright/test';
import { findOverflow } from '../find-overflow.ts';
import { findWcagViolations } from '../wcag-violations.ts';
import { expect, phone, test, wide } from './open-ads.ts';

const question = 'Where does your company work?';
const notice = /^Our privacy notice says that we share contact details/;
const counting = 'What you have to confirm shows here once the leads are counted.';
const wholePage = 1800;
const longest = [
  'South Georgia and the South Sandwich Islands',
  'United States Minor Outlying Islands',
  'Saint Vincent and the Grenadines',
  'Heard Island and McDonald Islands',
  'Democratic Republic of the Congo',
  'British Indian Ocean Territory',
];

function findCountries(page: Page, name = question) {
  return page.getByRole('combobox', { name });
}

async function chooseCountry(page: Page, typed: string, name = question) {
  const field = findCountries(page, name);
  await field.fill(typed);
  await field.press('Enter');
  await expect(field).toHaveValue('');
}

test('the first audience asks where the company works, and the next one does not', async ({
  page,
  openScenario,
}) => {
  await page.setViewportSize(wide);
  const { listIds } = await openScenario({ accounts: ['linkedin'], companyCountries: [] });
  const address = `/ads/new?list=${listIds['Freight buyers']}`;
  await page.goto(address);
  await expect(page.getByRole('heading', { name: 'No country yet' })).toBeVisible();
  await expect(findCountries(page)).toHaveAccessibleDescription(
    'Every country where it is registered, has an office, or has people working on these ads',
  );
  await expect(page.getByText(counting)).toBeVisible();
  await expect(page.getByRole('checkbox', { name: notice })).toHaveCount(0);

  await page.getByRole('button', { name: 'Create audience' }).press('Enter');
  await expect(findCountries(page)).toBeFocused();
  await expect(page.getByText('Choose at least one country.')).toBeVisible();
  expect(await findWcagViolations(page)).toEqual([]);

  await chooseCountry(page, 'KSA');
  await expect(
    page.getByText('Your company works in Saudi Arabia, so nobody can be sent for now.'),
  ).toBeVisible();
  await expect(page.getByText(counting)).toHaveCount(0);
  await expect(page.getByRole('link', { name: /^Why these rules/ })).toBeVisible();
  await findCountries(page).press('Backspace');
  await expect(page.getByRole('button', { name: 'Remove Saudi Arabia' })).toHaveCount(0);
  await chooseCountry(page, 'united states');
  await expect(page.getByRole('heading', { name: 'Nobody yet' })).toBeVisible();

  await page.getByRole('checkbox', { name: notice }).press('Space');
  await expect(page.getByRole('heading', { name: 'Up to 400 people' })).toBeVisible();

  await findCountries(page).pressSequentially('Germ');
  await page.getByRole('button', { name: 'Create audience' }).click();
  await expect(findCountries(page)).toBeFocused();
  await expect(findCountries(page)).toHaveAccessibleDescription(/^Choose one from the list\./);
  await expect(page).toHaveURL(address);
  await findCountries(page).fill('');

  await page.getByRole('button', { name: 'Create audience' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'was made' })).toHaveCount(1);

  await page.goto(address);
  await expect(page.getByRole('heading', { name: '400 leads are left out' })).toBeVisible();
  await expect(findCountries(page)).toHaveCount(0);
  await page.goto('/settings');
  const part = page.getByRole('region', { name: 'Where your company works' });
  await expect(part.getByText('United States', { exact: true })).toBeVisible();
  await expect(part.getByText(/^Answered by Ines Falk, /)).toBeVisible();
});

test('whoever answers second reads what was stored, and looks again', async ({
  context,
  page,
  openScenario,
}) => {
  const { listIds } = await openScenario({ accounts: ['linkedin'], companyCountries: [] });
  const other = await context.newPage();
  for (const [form, country] of [
    [page, 'Germany'],
    [other, 'United States'],
  ] as const) {
    await form.setViewportSize(wide);
    await form.goto(`/ads/new?list=${listIds['Freight buyers']}`);
    await chooseCountry(form, country);
    await form.getByRole('textbox', { name: 'Audience name' }).fill(`For ${country}`);
  }
  await page.getByRole('button', { name: 'Create audience' }).click();
  await expect(page).toHaveURL('/ads');

  await other.getByRole('button', { name: 'Create audience' }).click();
  await expect(
    other.getByText(
      'The countries of your company are already saved: Germany. Look at the numbers again, then save. You can change the countries in the settings.',
    ),
  ).toBeVisible();
  await expect(findCountries(other)).toHaveCount(0);
  await expect(other.getByRole('button', { name: 'Create audience' })).toBeFocused();
  await expect(other.getByText('No date when they agreed')).toBeVisible();
  await expect(other.getByRole('textbox', { name: 'Audience name' })).toHaveValue(
    'For United States',
  );
  expect(await findWcagViolations(other)).toEqual([]);

  await other.getByRole('button', { name: 'Create audience' }).click();
  await expect(other).toHaveURL('/ads');
});

test('an older audience says what is missing, and is answered in its settings', async ({
  page,
  openScenario,
}) => {
  await page.setViewportSize(phone);
  const { audienceIds } = await openScenario({ companyCountries: [], hasAudiences: true });
  const address = `/ads/${audienceIds['Freight buyers']}`;
  await page.goto(address);
  await expect(page.getByText('Say where your company works')).toBeVisible();
  await page.getByRole('link', { name: 'Answer' }).press('Enter');
  await expect(page).toHaveURL(`${address}/settings`);

  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(findCountries(page)).toBeFocused();
  await chooseCountry(page, 'US');
  await page.getByRole('button', { name: 'Save changes' }).click();

  await expect(page).toHaveURL(address);
  await expect(page.getByText('Say where your company works')).toHaveCount(0);
});

test('a paused audience without an answer says both in one notice', async ({
  page,
  openScenario,
}) => {
  await page.setViewportSize(wide);
  const { audienceIds } = await openScenario({
    companyCountries: [],
    hasAudiences: true,
    changes: ['paused'],
  });
  await page.goto(`/ads/${audienceIds['Freight buyers']}`);
  await expect(
    page.getByText(
      'The sync is paused. It adds nobody until you answer and resume it, and only people with a date when they agreed to ads stay in it.',
    ),
  ).toBeVisible();
  await expect(page.getByText('The sync is paused', { exact: true })).toHaveCount(0);
  await expect(page.getByText(/adds nobody/)).toHaveCount(1);
});

test('an admin changes the countries in the settings with the keyboard', async ({
  page,
  openScenario,
}) => {
  await page.setViewportSize(wide);
  await openScenario({ companyCountries: ['US'] });
  await page.goto('/settings');
  const part = page.getByRole('region', { name: 'Where your company works' });
  const change = part.getByRole('link', { name: 'Change countries' });
  await change.press('Enter');
  const dialog = page.getByRole('dialog', { name: question });
  await expect(findCountries(page, 'Countries')).toBeFocused();
  await expect(
    dialog.getByText('We check every audience again, and people may be taken out.'),
  ).toBeVisible();

  await findCountries(page, 'Countries').press('Backspace');
  await dialog.getByRole('button', { name: 'Save countries' }).press('Enter');
  await expect(findCountries(page, 'Countries')).toBeFocused();
  await expect(dialog.getByText('Choose at least one country.')).toBeVisible();
  await findCountries(page, 'Countries').fill('egy');
  await page.getByRole('option', { name: 'Egypt' }).click();
  await expect(
    dialog.getByText('Your company works in Egypt, so nobody can be sent for now.'),
  ).toBeVisible();
  expect(await findWcagViolations(page)).toEqual([]);
  await dialog.getByRole('button', { name: 'Save countries' }).press('Enter');

  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL('/settings');
  await expect(part.getByText('Egypt', { exact: true })).toBeVisible();
  await expect(change).toBeFocused();
  await expect(page.getByRole('textbox', { name: 'Workspace name' })).toHaveValue('Workspace');
});

test('the settings dialog saves with the mouse right after a choice, and never without a typed country', async ({
  page,
  openScenario,
}) => {
  await page.setViewportSize(wide);
  await openScenario({ companyCountries: ['US'] });
  await page.goto('/settings/countries');
  const field = findCountries(page, 'Countries');
  const save = page.getByRole('button', { name: 'Save countries' });
  await field.pressSequentially('Emir');
  await field.press('Tab');
  await save.click();
  await expect(field).toBeFocused();
  await expect(field).toHaveAccessibleDescription(/^Choose one from the list\./);
  await expect(page).toHaveURL('/settings/countries');

  await field.fill('ger');
  await page.getByRole('option', { name: 'Germany' }).click();
  await expect(page.getByRole('option')).toHaveCount(0);
  await field.press('ArrowDown');
  await expect(page.getByRole('option').first()).toBeVisible();
  await field.press('Escape');
  await expect(page.getByRole('option')).toHaveCount(0);
  await field.fill('kuw');
  await page.getByRole('option', { name: 'Kuwait' }).click();
  await save.click({ timeout: 5000 });

  await expect(page).toHaveURL('/settings');
  const part = page.getByRole('region', { name: 'Where your company works' });
  await expect(part.getByText('Germany, Kuwait and United States')).toBeVisible();
});

test('many countries with long names never scroll sideways', async ({ page, openScenario }) => {
  test.slow();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 320, height: 640 });
  const { listIds } = await openScenario({ companyCountries: [] });
  for (const [address, label] of [
    [`/ads/new?list=${listIds['Freight buyers']}`, question],
    ['/settings/countries', 'Countries'],
  ] as const) {
    await page.goto(address);
    for (const country of longest) {
      await chooseCountry(page, country, label);
    }
    await expect(page.getByRole('button', { name: /^Remove / })).toHaveCount(longest.length);
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: wholePage });
      await page.evaluate(() => {
        window.scrollTo(0, 0);
      });
      expect(await findOverflow(page), `${address} at ${width} px`).toBe(0);
      expect(await findWcagViolations(page), `${address} at ${width} px`).toEqual([]);
    }
    await page.setViewportSize({ width: 320, height: 640 });
    await findCountries(page, label).click();
    await expect(page.getByRole('option', { name: 'Albania' })).toBeVisible();
    expect(await findOverflow(page)).toBe(0);
  }
});
