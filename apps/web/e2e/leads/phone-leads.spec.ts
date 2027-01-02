import { changeAnswers, readRequests } from './example-api.ts';
import { exampleLeads, idOf } from './example-leads.ts';
import {
  answerList,
  answerRuns,
  exampleRuns,
  historyDay,
  listAddress,
  makeHead,
  ruthDetail,
  ruthId,
} from './example-lists.ts';
import { expect, expectAccessible, phone, test } from './open-leads.ts';

test.use({ viewport: phone });

const answers = {
  ...answerList(makeHead({ name: 'Operations leaders' })),
  [`GET ${listAddress}/rows/${ruthId}`]: { body: ruthDetail },
};

test('lists the leads with how to reach them and the run', async ({ page, open }) => {
  await open(answers, listAddress);
  const leads = page.getByRole('list', { name: 'Leads' });
  await expect(leads.getByRole('link', { name: 'Judith Whitlock' })).toContainText(
    'VP of Operations, Alder & Rowej.whitlock@alderrowe.com',
  );
  await expect(leads.getByRole('link', { name: 'Oriol Casals' })).toContainText(
    'No email, no phone',
  );
  await expect(page.getByRole('grid')).toHaveCount(0);
  const line = page.getByRole('region', { name: 'Run', exact: true });
  await expect(line).toContainText('Running, 13 of 120');
  await expect(line).toContainText('18.4 credits used');
  await expect(line.getByRole('button', { name: 'Pause run' })).toBeInViewport();
  await expectAccessible(page);

  await page.getByRole('button', { name: 'More' }).click();
  await expect(page.getByRole('menuitem', { name: 'End run' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Export as CSV' })).toBeVisible();
  await expectAccessible(page);
});

test('opens one lead with Email and Call', async ({ page, open }) => {
  await open(answers, listAddress);
  await page.getByRole('link', { name: 'Ruth Okafor' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Lead 5 of 120' })).toBeFocused();
  await expect(page.getByRole('heading', { name: 'Ruth Okafor' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Email', exact: true })).toHaveAttribute(
    'href',
    'mailto:ruth@ospreytile.co',
  );
  await expect(page.getByRole('link', { name: 'Call' })).toHaveAttribute(
    'href',
    'tel:+14045550163',
  );
  await expect(page.getByRole('region', { name: 'Work email lookup' })).toContainText(
    'ResultVerified',
  );
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await expectAccessible(page);

  await page.getByRole('button', { name: 'Back to the list' }).click();
  await expect(page).toHaveURL(listAddress);
  await expect(page.getByRole('link', { name: 'Ruth Okafor' })).toBeVisible();
});

test('edits the values of a lead', async ({ page, open }) => {
  const place = `PATCH ${listAddress}/rows/${ruthId}/cells/${idOf(2, 3)}`;
  const ruth = exampleLeads[4];
  await open(answers, `${listAddress}/leads/${ruthId}`);
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Edit values' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Edit values' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Job title' }).fill('Plant Manager');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Job title not saved')).toBeVisible();

  const lead = { ...ruth, values: { ...ruth?.values, 3: 'Plant Manager' } };
  await changeAnswers({
    [place]: { body: { lead, isDateDeleted: false } },
    [`GET ${listAddress}/rows/${ruthId}`]: { body: { ...ruthDetail, lead } },
  });
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(
    page.getByRole('paragraph').filter({ hasText: 'Plant Manager, Osprey Tile' }),
  ).toBeVisible();
  expect((await readRequests(place)).at(-1)?.body).toEqual({ value: 'Plant Manager' });
});

test('shows the run history and opens a run as its own page', async ({ page, open }) => {
  await page.clock.setFixedTime(historyDay);
  await open(answerRuns(), '/runs');
  await expect(
    page.getByRole('link', { name: 'Work email, Clinic owners, north west' }),
  ).toContainText('23 Dec, 120 leads, 58.7 creditsFinished');
  await expect(page.getByRole('link', { name: 'Work email, Freight buyers' })).toContainText(
    '19 Dec, 210 of 400 leads, 100 creditsEnded',
  );
  await expectAccessible(page);

  await page.getByRole('link', { name: 'Phone, Clinic owners, north west' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Phone' })).toBeFocused();
  await expect(page.getByRole('region', { name: 'Results for 64 of 120 leads' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Resume run' })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Back to run history' }).click();
  await expect(page).toHaveURL('/runs');
  expect(exampleRuns).toHaveLength(5);
});
