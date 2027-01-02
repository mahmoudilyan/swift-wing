import type { Page } from '@playwright/test';
import { findOverflow } from '../find-overflow.ts';
import { findWcagViolations } from '../wcag-violations.ts';
import type { PreparedScenario, Scenario } from './ads-api.ts';
import { expect, phone, test, wide } from './open-ads.ts';

type Screen = {
  name: string;
  scenario: Scenario;
  address: (prepared: PreparedScenario) => string;
  shows: string;
  isLong?: boolean;
};

const sizes = [wide, { width: 768, height: 1024 }, phone, { width: 320, height: 640 }];
const freight = ({ audienceIds }: PreparedScenario) => `/ads/${audienceIds['Freight buyers']}`;

const wholePage = 4200;

const screens: Screen[] = [
  {
    name: 'no ad account',
    scenario: { accounts: [] },
    address: () => '/ads',
    shows: 'Show ads to the people in your lists',
  },
  {
    name: 'no audiences',
    scenario: { accounts: ['linkedin'] },
    address: () => '/ads',
    shows: 'No audiences yet',
  },
  {
    name: 'audiences',
    scenario: { hasAudiences: true },
    address: () => '/ads',
    shows: 'Ad audiences',
  },
  {
    name: 'nothing found',
    scenario: { hasAudiences: true },
    address: () => '/ads?q=nobody',
    shows: 'No audience matches this.',
  },
  {
    name: 'an account that stopped',
    scenario: { hasAudiences: true, changes: ['meta_signed_out', 'linkedin_ends_soon'] },
    address: () => '/ads',
    shows: 'Meta signed you out',
  },
  {
    name: 'choosing a platform',
    scenario: { hasAudiences: true, accounts: ['linkedin', 'meta', 'google_ads'] },
    address: () => '/ads/connect',
    shows: 'Connect an ad account',
  },
  {
    name: 'a new audience',
    scenario: { hasAudiences: true },
    address: ({ listIds }) => `/ads/new?list=${listIds['Food producers, DACH']}`,
    shows: 'Nobody yet',
  },
  {
    name: 'the first audience, which asks where the company works',
    scenario: { companyCountries: [] },
    address: ({ listIds }) => `/ads/new?list=${listIds['Food producers, DACH']}`,
    shows: 'No country yet',
  },
  {
    name: 'an audience from before the question about the company',
    scenario: { companyCountries: [], hasAudiences: true },
    address: freight,
    shows: 'Say where your company works',
  },
  {
    name: 'the settings of the workspace',
    scenario: { companyCountries: ['DE', 'GS', 'UM', 'VC'] },
    address: () => '/settings',
    shows: 'Where your company works',
    isLong: true,
  },
  {
    name: 'changing where the company works',
    scenario: { companyCountries: ['DE', 'GS', 'UM', 'VC'] },
    address: () => '/settings/countries',
    shows: 'Where does your company work?',
  },
  {
    name: 'a new audience with people who agreed in many ways',
    scenario: { changes: ['many_answers'] },
    address: ({ listIds }) => `/ads/new?list=${listIds['Fair visitors']}`,
    shows: 'How they agreed',
    isLong: true,
  },
  {
    name: 'an audience with people who need a confirmation',
    scenario: { hasAudiences: true, changes: ['not_confirmed', 'paused'] },
    address: freight,
    shows: 'Some people need your confirmation',
  },
  {
    name: 'an audience that leaves out many groups',
    scenario: { hasAudiences: true, changes: ['many_groups'] },
    address: freight,
    shows: 'and 2 more groups',
    isLong: true,
  },
  {
    name: 'an audience of a company in a closed country',
    scenario: { companyCountries: ['EG', 'US'], hasAudiences: true },
    address: freight,
    shows: 'Your company works in Egypt, so nobody can be sent for now.',
  },
  {
    name: 'why these rules',
    scenario: { accounts: [] },
    address: () => '/ads/rules',
    shows: 'This is not legal advice.',
    isLong: true,
  },
  {
    name: 'no lists',
    scenario: { hasLists: false },
    address: () => '/ads/new',
    shows: 'Make a list first',
  },
  {
    name: 'one audience',
    scenario: { hasAudiences: true },
    address: freight,
    shows: 'People matched, of 400 leads',
  },
  {
    name: 'one audience that stopped',
    scenario: {
      hasAudiences: true,
      changes: ['meta_signed_out', 'paused', 'list_deleted', 'people_to_take_out'],
    },
    address: freight,
    shows: 'The sync is paused',
  },
  {
    name: 'one audience that a platform does not empty',
    scenario: {
      hasAudiences: true,
      changes: ['paused', 'people_to_take_out', 'removals_refused'],
    },
    address: freight,
    shows: 'Meta refused access',
  },
  {
    name: 'the settings of an audience',
    scenario: { hasAudiences: true, changes: ['meta_signed_out'] },
    address: (prepared) => `${freight(prepared)}/settings`,
    shows: 'Audience settings',
  },
  {
    name: 'the settings of an audience whose list was deleted',
    scenario: { hasAudiences: true, changes: ['not_confirmed', 'list_deleted'] },
    address: (prepared) => `${freight(prepared)}/settings`,
    shows: 'The list was deleted, so nobody new is sent.',
  },
  {
    name: 'integrations',
    scenario: { hasAudiences: true, changes: ['meta_signed_out'] },
    address: () => '/settings/integrations',
    shows: 'Ad platforms',
    isLong: true,
  },
  {
    name: 'one integration',
    scenario: { hasAudiences: true, changes: ['meta_signed_out'] },
    address: () => '/settings/integrations/meta',
    shows: 'What Swiftwing can do',
    isLong: true,
  },
];

function findWords(page: Page, words: string) {
  return page
    .getByRole('heading', { name: words })
    .or(page.getByText(words, { exact: true }))
    .filter({ visible: true })
    .first();
}

for (const { address, isLong = false, name, scenario, shows } of screens) {
  test(`${name}: no WCAG 2.2 AA problem and no sideways scroll`, async ({ page, openScenario }) => {
    test.slow();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const prepared = await openScenario(scenario);
    await page.goto(address(prepared));
    for (const size of sizes) {
      await page.setViewportSize(isLong ? { ...size, height: wholePage } : size);
      await expect(findWords(page, shows)).toBeVisible();
      expect(await findWcagViolations(page), `${size.width} px`).toEqual([]);
      expect(await findOverflow(page), `${size.width} px`).toBe(0);
    }
  });
}

test('the words of a group are not broken on a narrow phone', async ({ page, openScenario }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const { audienceIds } = await openScenario({ hasAudiences: true, changes: ['not_confirmed'] });
  await page.goto(`/ads/${audienceIds['Food producers, DACH']}`);
  await expect(page.getByText('United States 2,100 Needs your confirmation')).toBeVisible();
  const reasons = page.getByRole('listitem').getByText('Needs your confirmation', { exact: true });
  await expect(reasons.first()).toBeVisible();
  const rowsOfWord = await reasons.evaluateAll((elements) =>
    elements.map((element) => {
      const range = document.createRange();
      const text = element.firstChild;
      const words = text?.textContent ?? '';
      if (text !== null) {
        range.setStart(text, words.indexOf('confirmation'));
        range.setEnd(text, words.length);
      }
      return range.getClientRects().length;
    }),
  );
  expect(new Set(rowsOfWord)).toEqual(new Set([1]));
});
