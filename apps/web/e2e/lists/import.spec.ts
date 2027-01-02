import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { expect, expectAccessible, findRows, phone, test } from './open-lists.ts';
import { csvFile, partnerReferrals } from './partner-referrals.ts';

const leftOut = 'Rows that were left out';
const reasons = [
  'LineRowWhy it was left out',
  '41Halvorsen MarineNo name',
  '87Yusuf DemirelNo company and no website',
  '203Paula Reinholt, Stennis GlassSame person as line 17',
  '266Colm Devane, colmdevaneNot a website address',
];

type CsvFile = ReturnType<typeof csvFile>;

function findDialog(page: Page) {
  return page.getByRole('dialog');
}

async function chooseFile(page: Page, file: CsvFile | string) {
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    findDialog(page)
      .getByRole('button', { name: /^Choose a/ })
      .click(),
  ]);
  await chooser.setFiles(file);
}

async function dropFiles(page: Page, files: CsvFile[]) {
  const transfer = await page.evaluateHandle(
    (contents) => {
      const data = new DataTransfer();
      for (const { name, text } of contents) {
        data.items.add(new File([text], name, { type: 'text/csv' }));
      }
      return data;
    },
    files.map(({ buffer, name }) => ({ name, text: buffer.toString() })),
  );
  const heading = findDialog(page).getByRole('heading');
  await heading.dispatchEvent('dragenter', { dataTransfer: transfer });
  await heading.dispatchEvent('drop', { dataTransfer: transfer });
}

function findChoices(page: Page) {
  return findDialog(page).getByRole('combobox', { name: /^Where .* goes$/ });
}

async function choose(page: Page, column: string, target: string) {
  await findDialog(page)
    .getByRole('combobox', { name: `Where ${column} goes` })
    .click();
  await page.getByRole('option', { name: target, exact: true }).click();
}

async function readChoices(page: Page) {
  return findChoices(page).evaluateAll((fields) =>
    fields.map((field) => (field instanceof HTMLInputElement ? field.value : '')),
  );
}

test.beforeEach(async ({ page, prepare }) => {
  await prepare.clear();
  await page.goto('/lists/import');
  await expect(findDialog(page).getByRole('heading')).toBeFocused();
});

test('imports a file, explains the rows it leaves out, and takes them once they are fixed', async ({
  page,
}) => {
  await expectAccessible(page);
  await chooseFile(page, csvFile('partner-referrals.csv', partnerReferrals));
  const dialog = findDialog(page);
  await expect(dialog.getByText('partner-referrals.csv, 318 rows')).toBeVisible();
  await expect(dialog.getByRole('heading')).toBeFocused();
  await expect(dialog.getByRole('textbox', { name: 'List name' })).toHaveValue('Partner referrals');
  expect(await readChoices(page)).toEqual([
    'Name',
    'Company',
    'Company domain',
    'Job title',
    'New column, Partner',
    'New column, Notes',
  ]);
  await choose(page, 'notes', 'Leave out');
  await expect(dialog.getByText('5 of 6 columns will be imported')).toBeVisible();
  await expectAccessible(page);

  await dialog.getByRole('button', { name: 'Import 318 rows' }).click();
  await expect(page.getByRole('dialog', { name: '314 leads imported' })).toBeVisible();
  await expect(dialog.getByRole('heading')).toBeFocused();
  await expect(
    dialog.getByText('4 of the 318 rows in partner-referrals.csv were left out.'),
  ).toBeVisible();
  await expect(findRows(page, leftOut)).toHaveText(reasons);
  await expectAccessible(page);

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('link', { name: 'Download the 4 rows' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('partner-referrals-left-out.csv');
  const text = await readFile(await download.path(), 'utf8');
  expect(text.startsWith('\uFEFFfull_name,company,website,role,partner,notes,Why it was')).toBe(
    true,
  );
  await dialog.getByRole('link', { name: 'Open list' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Partner referrals' })).toBeVisible();
  await expect(page.getByText('314 leads')).toBeVisible();

  await page.getByRole('link', { name: 'Import leads' }).click();
  await expect(dialog).toContainText('Each row becomes a lead in Partner referrals.');
  const fixed = text
    .replace(',Halvorsen Marine,', 'Ada Halvorsen,Halvorsen Marine,')
    .replace('Yusuf Demirel,,', 'Yusuf Demirel,Demirel Ltd,')
    .replace(',colmdevane,', ',colmdevane.example,');
  await chooseFile(page, csvFile('partner-referrals-left-out.csv', fixed));
  await expect(dialog.getByText('partner-referrals-left-out.csv, 4 rows')).toBeVisible();
  await expect(dialog.getByRole('textbox', { name: 'List name' })).toHaveCount(0);
  expect((await readChoices(page)).slice(-3)).toEqual([
    'Partner',
    'New column, Notes',
    'Leave out',
  ]);
  await dialog.getByRole('button', { name: 'Import 4 rows' }).click();
  await expect(page.getByRole('dialog', { name: '3 leads imported' })).toBeVisible();
  await expect(findRows(page, leftOut)).toHaveText([
    'LineRowWhy it was left out',
    '4Paula Reinholt, Stennis GlassAlready in this list',
  ]);
  await page.keyboard.press('Escape');
  await expect(page.getByText('317 leads')).toBeVisible();
});

test('says what is missing before it sends anything', async ({ page }) => {
  let imports = 0;
  page.on('request', (request) => {
    imports += request.url().includes('step=import') ? 1 : 0;
  });
  await chooseFile(page, csvFile('leads.csv', 'Name,Company,Notes\nAda,Acme,Good\n'));
  const dialog = findDialog(page);
  const start = dialog.getByRole('button', { name: 'Import 1 row' });
  await choose(page, 'Name', 'Leave out');
  await choose(page, 'Company', 'New column, Company');
  await start.click();
  await expect(page.locator(':focus')).toHaveText('Choose which column is the name.');
  await expect(
    dialog.getByText('Choose which column is the company or its website.'),
  ).toBeVisible();
  await expectAccessible(page);

  await choose(page, 'Name', 'Name');
  await choose(page, 'Notes', 'Name');
  await choose(page, 'Company', 'Company');
  await expect(dialog.getByText('Name is used twice.')).toHaveCount(2);
  await start.click();
  await expect(findChoices(page).first()).toBeFocused();
  await expect(findChoices(page).first()).toHaveAttribute('aria-invalid', 'true');
  await expect(findChoices(page).first()).toHaveAccessibleDescription('Name is used twice.');
  await expectAccessible(page);

  await choose(page, 'Notes', 'New column, Notes');
  await dialog.getByRole('textbox', { name: 'List name' }).fill('');
  await start.click();
  await expect(dialog.getByRole('textbox', { name: 'List name' })).toBeFocused();
  await expect(dialog.getByText('Enter a list name.')).toBeVisible();
  expect(imports).toBe(0);
});

test('keeps the choices on the way back, until another file is chosen', async ({ page }) => {
  await chooseFile(page, csvFile('first.csv', 'Name,Company,Notes\nAda,Acme,Good\n'));
  const dialog = findDialog(page);
  await choose(page, 'Notes', 'Leave out');
  await dialog.getByRole('textbox', { name: 'List name' }).fill('My leads');
  await dialog.getByRole('button', { name: 'Back' }).click();
  await expect(dialog.getByRole('heading')).toBeFocused();
  await expect(dialog.getByText('first.csv')).toBeVisible();
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await expect(dialog.getByRole('textbox', { name: 'List name' })).toHaveValue('My leads');
  expect(await readChoices(page)).toEqual(['Name', 'Company', 'Leave out']);

  await dialog.getByRole('button', { name: 'Back' }).click();
  await chooseFile(page, csvFile('second.csv', 'Name,Company,Notes\nBob,Birch,\n'));
  await expect(dialog.getByRole('textbox', { name: 'List name' })).toHaveValue('Second');
  expect(await readChoices(page)).toEqual(['Name', 'Company', 'New column, Notes']);
});

test('takes a dropped file, one at a time', async ({ page }) => {
  const file = csvFile('dropped.csv', 'Name,Company\nAda,Acme\n');
  await dropFiles(page, [file, file]);
  await expect(findDialog(page).getByRole('alert')).toHaveText('Drop one file at a time.');
  await expectAccessible(page);
  await dropFiles(page, [file]);
  await expect(findDialog(page).getByText('dropped.csv, 1 row')).toBeVisible();
});

for (const { problem, content, reason } of [
  { problem: 'empty', content: '', reason: 'The file is empty.' },
  {
    problem: 'without rows',
    content: 'Name,Company\n\n',
    reason: 'The file has a header but no rows below it.',
  },
  {
    problem: 'larger than 25 MB',
    content: 'a'.repeat(25 * 1024 * 1024 + 1),
    reason: 'The file is larger than 25 MB. Split it into smaller files.',
  },
]) {
  test(`explains why it refuses a file that is ${problem}, and takes the next one`, async ({
    page,
  }) => {
    await chooseFile(page, csvFile('leads.csv', content));
    const dialog = findDialog(page);
    await expect(dialog.getByRole('alert')).toHaveText(reason);
    await expect(dialog.getByRole('button', { name: 'Continue' })).toBeDisabled();
    await chooseFile(page, csvFile('leads.csv', 'Name,Company\nAda,Acme\n'));
    await expect(dialog.getByRole('button', { name: 'Import 1 row' })).toBeVisible();
  });
}

test('says that it checks the file, and cannot be closed while it imports', async ({ page }) => {
  const checking = Promise.withResolvers<true>();
  const importing = Promise.withResolvers<true>();
  await page.route(/step=check/, async (route) => {
    await checking.promise;
    await route.continue();
  });
  await page.route(/step=import/, async (route) => {
    await importing.promise;
    await route.continue();
  });
  const dialog = findDialog(page);
  await chooseFile(page, csvFile('leads.csv', 'Name,Company\nAda,Acme\n'));
  await expect(dialog.getByRole('status')).toHaveText('Checking leads.csv');
  checking.resolve(true);
  await dialog.getByRole('button', { name: 'Import 1 row' }).click();
  await expect(dialog.getByRole('button', { name: 'Importing' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Back' })).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  importing.resolve(true);
  await expect(page.getByRole('dialog', { name: '1 lead imported' })).toBeVisible();
  await expect(dialog.getByText('Every row in leads.csv was imported.')).toBeVisible();
  await expect(dialog.getByRole('link', { name: /^Download/ })).toHaveCount(0);
});

test('keeps every choice when the connection drops, and imports once', async ({
  page,
  context,
}) => {
  await chooseFile(page, csvFile('leads.csv', 'Name,Company\nAda,Acme\n'));
  const dialog = findDialog(page);
  const name = dialog.getByRole('textbox', { name: 'List name' });
  await name.fill('Kept name');
  await context.setOffline(true);
  await dialog.getByRole('button', { name: 'Import 1 row' }).click();
  await expect(dialog.getByRole('alert')).toContainText('We lost the connection');
  await expect(name).toHaveValue('Kept name');
  await context.setOffline(false);
  await dialog.getByRole('button', { name: 'Import 1 row' }).click();
  await expect(page.getByRole('dialog', { name: '1 lead imported' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByText('1 list', { exact: true })).toBeVisible();
});

test('fits a phone, where every column is a block of its own', async ({ page }) => {
  await page.setViewportSize(phone);
  await chooseFile(page, csvFile('partner-referrals.csv', partnerReferrals));
  const dialog = findDialog(page);
  await expect(
    dialog.getByRole('list', { name: 'Where each column goes' }).getByRole('listitem'),
  ).toHaveCount(6);
  await dialog.getByRole('button', { name: 'Import 318 rows' }).click();
  await expect(
    dialog.getByRole('list', { name: leftOut }).getByRole('listitem').first(),
  ).toHaveText('Line 41Halvorsen MarineNo name');
});

const purposeQuestion = 'What did these people agree to?';
const wayQuestion = 'How did they agree?';
const consentRows = [
  'Name,Company,Consent date',
  'Ada,Acme,03/04/2026',
  'Bob,Birch,05/06/2026',
  'Cleo,Cedar,last spring',
  '',
].join('\n');

test('asks what people agreed to, how to read a date and how they agreed', async ({ page }) => {
  let imports = 0;
  page.on('request', (request) => {
    imports += request.url().includes('step=import') ? 1 : 0;
  });
  await chooseFile(page, csvFile('signed.csv', consentRows));
  const dialog = findDialog(page);
  const start = dialog.getByRole('button', { name: 'Import 3 rows' });
  const purpose = dialog.getByRole('radiogroup', { name: purposeQuestion });
  const ads = purpose.getByRole('radio', { name: 'Ads on social networks' });
  const way = dialog.getByRole('textbox', { name: wayQuestion });
  await expect(purpose).toBeVisible();
  await expect(way).toHaveCount(0);

  await start.click();
  await expect(ads).toBeFocused();
  await expect(purpose).toHaveAccessibleDescription('Choose what they agreed to.');
  await expectAccessible(page);
  await page.keyboard.press('Space');
  await expect(ads).toBeChecked();
  expect(await readChoices(page)).toEqual(['Name', 'Company', 'Agreed to ads on']);

  const order = dialog.getByRole('radiogroup', { name: 'How should we read 03/04/2026?' });
  await expect(order.getByRole('radio')).toHaveCount(2);
  await expect(dialog.getByRole('status')).toHaveText(
    'We use Consent date as the day when they agreed.',
  );
  await expect(way).toHaveAccessibleDescription(
    'For example: Tick box in our plugin, with a link to it',
  );
  await start.click();
  await expect(order.getByRole('radio', { name: '3 April' })).toBeFocused();
  await expect(way).toHaveAccessibleDescription('Say how they agreed.');
  await expectAccessible(page);
  await page.keyboard.press('ArrowDown');
  await expect(order.getByRole('radio', { name: '4 March' })).toBeChecked();
  await page.keyboard.press('ArrowUp');
  await expect(order.getByRole('radio', { name: '3 April' })).toBeChecked();

  await way.fill('Yes');
  await start.click();
  await expect(way).toBeFocused();
  await expect(way).toHaveAccessibleDescription('Yes or no is not enough. Say how they agreed.');
  expect(imports).toBe(0);
  await way.fill('Tick box in our plugin');
  await start.click();

  await expect(page.getByRole('dialog', { name: '3 leads imported' })).toBeVisible();
  await expect(
    dialog.getByText('2 leads have a date when they agreed. 1 date could not be read.'),
  ).toBeVisible();
  await expectAccessible(page);

  await dialog.getByRole('link', { name: 'Open list' }).click();
  await page.getByRole('link', { name: 'Import leads' }).click();
  const later = 'Name,Company,Agreed to ads on\nAda,Acme,2026-07-01\nBob,Birch,2026-01-01\n';
  await chooseFile(page, csvFile('later.csv', later));
  await expect(purpose).toHaveCount(0);
  await way.fill('Form at our fair');
  await dialog.getByRole('button', { name: 'Import 2 rows' }).click();
  await expect(
    dialog.getByText('1 person was already in the list and got their date.'),
  ).toBeVisible();
  await expect(page.getByRole('dialog', { name: '1 person got their date' })).toBeVisible();
  await expect(dialog.getByText('1 of the 2 rows in later.csv was left out.')).toBeVisible();
  await expect(findRows(page, leftOut)).toHaveText([
    'LineRowWhy it was left out',
    '3Bob, BirchAlready in this list',
  ]);
});

test('leaves the agreement out when people agreed only to emails, and says so first', async ({
  page,
}) => {
  await page.setViewportSize(phone);
  await chooseFile(page, csvFile('signed.csv', consentRows));
  const dialog = findDialog(page);
  await dialog.getByRole('radio', { name: 'Only emails' }).check();
  await expect(dialog.getByRole('status')).toHaveText(
    'We leave out Consent date, and store no agreement to ads.',
  );
  expect(await readChoices(page)).toEqual(['Name', 'Company', 'Leave out']);
  await expect(dialog.getByText('2 of 3 columns will be imported')).toBeVisible();
  await expectAccessible(page);

  await dialog.getByRole('button', { name: 'Import 3 rows' }).click();
  await expect(page.getByRole('dialog', { name: '3 leads imported' })).toBeVisible();
  await expect(dialog.getByText('a date when they agreed')).toHaveCount(0);
  await dialog.getByRole('link', { name: 'Open list' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Signed' })).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.getByText('3 leads')).toBeVisible();
  await expect(page.getByText('Consent date')).toHaveCount(0);
});

test('asks which column has the day, and lets somebody untick a column about another matter', async ({
  page,
}) => {
  const lines = [
    'Name,Company,Consent withdrawn on,Consent date,Opt-in date,Ads consent,Opted out of SMS,Status',
    'Ada,Acme,2026-09-01,2026-04-03,2026-04-04,Yes,,',
    'Bob,Birch,,2026-04-03,2026-04-04,No,,',
    'Cleo,Cedar,,2026-04-03,2026-04-04,Yes,By phone,',
    'Dan,Dune,,2026-04-03,2026-04-04,,,',
    'Eve,Elm,,2026-04-03,2026-04-04,Yes,,Unsubscribed',
    '',
  ];
  await chooseFile(page, csvFile('history.csv', lines.join('\n')));
  const dialog = findDialog(page);
  const start = dialog.getByRole('button', { name: 'Import 5 rows' });
  await dialog.getByRole('radio', { name: 'Ads on social networks' }).check();
  const day = dialog.getByRole('radiogroup', {
    name: 'Which column says when they agreed to ads?',
  });
  await expect(day.getByRole('radio')).toHaveCount(3);

  await start.click();
  await expect(day.getByRole('radio', { name: 'Consent date' })).toBeFocused();
  await expect(day).toHaveAccessibleDescription('Choose a column.');
  await expectAccessible(page);
  await page.keyboard.press('ArrowDown');
  await expect(day.getByRole('radio', { name: 'Opt-in date' })).toBeChecked();
  expect((await readChoices(page)).slice(2)).toEqual([
    'New column, Consent withdrawn on',
    'New column, Consent date',
    'Agreed to ads on',
    'New column, Ads consent',
    'New column, Opted out of SMS',
    'New column, Status',
  ]);
  const read = dialog.getByRole('group', {
    name: 'These columns can take a date away. Untick one that is not about ads.',
  });
  await expect(read).toHaveAccessibleDescription(
    'An empty cell changes nothing. Any other cell takes the date of its row away, unless it clearly says that the person still agrees.',
  );
  await expect(read.getByRole('checkbox', { checked: true })).toHaveCount(5);
  await expect(read.locator('label')).toHaveText([
    'Consent withdrawn on: up to 1 row',
    'Consent date: 0 rows',
    'Ads consent: up to 1 row',
    'Opted out of SMS: up to 1 row',
    'Status: up to 1 row',
  ]);
  const way = dialog.getByRole('textbox', { name: wayQuestion });
  await way.fill('Banner with accept and reject');
  await start.click();
  await expect(way).toBeFocused();
  await expect(way).toHaveAccessibleDescription(
    'This reads like a no, because of "reject". Say it in other words.',
  );
  await expectAccessible(page);
  await way.fill('Tick box in our plugin');
  for (let step = 0; step < 4; step += 1) {
    await page.keyboard.press('Tab');
  }
  const sms = read.getByRole('checkbox', { name: 'Opted out of SMS: up to 1 row' });
  await expect(sms).toBeFocused();
  await page.keyboard.press('Space');
  await expect(sms).not.toBeChecked();
  await expectAccessible(page);

  await start.click();
  await expect(page.getByRole('dialog', { name: '5 leads imported' })).toBeVisible();
  await expect(
    dialog.getByText(
      '2 leads have a date when they agreed. 3 leads got no date, because the file does not clearly say yes.',
    ),
  ).toBeVisible();
  await expectAccessible(page);

  await dialog.getByRole('link', { name: 'Open list' }).click();
  await page.getByRole('link', { name: 'Import leads' }).click();
  const withdrawn =
    'Name,Company,Agreed to ads on,How they agreed to ads\nCleo,Cedar,2026-06-01,Not accepted\n';
  await chooseFile(page, csvFile('withdrawn.csv', withdrawn));
  await expect(
    dialog.getByText('1 answer in How they agreed to ads reads like a no. This row gets no date.'),
  ).toBeVisible();
  await dialog.getByRole('textbox', { name: wayQuestion }).fill('Tick box in our plugin');
  await dialog.getByRole('button', { name: 'Import 1 row' }).click();
  await expect(
    dialog.getByText(
      'For 1 person the file does not clearly say yes, but they still have a date in this list. Delete it there, or put them on do not contact.',
    ),
  ).toBeVisible();
  await expect(findRows(page, leftOut)).toHaveText([
    'LineRowWhy it was left out',
    '2Cleo, CedarNo clear yes in the file, still has a date',
  ]);
  await expectAccessible(page);

  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: 'Import leads' }).click();
  const unsubscribed = 'Name,Company,Status\nCleo,Cedar,Unsubscribed\nDan,Dune,Subscribed\n';
  await chooseFile(page, csvFile('unsubscribed.csv', unsubscribed));
  await expect(
    dialog.getByRole('group', {
      name: 'This column can take a date away. Untick it if it is not about ads.',
    }),
  ).toHaveAccessibleDescription(
    'We take no date from this file. People who are already in this list lose their date when their row clearly says no or that they withdrew. A row that is older than their date changes nothing.',
  );
  await expect(
    dialog.getByRole('checkbox', { name: 'Status: up to 1 row', checked: true }),
  ).toBeVisible();
  await expect(dialog.getByRole('textbox', { name: wayQuestion })).toHaveCount(0);
  await expectAccessible(page);
  await dialog.getByRole('button', { name: 'Import 2 rows' }).click();
  await expect(page.getByRole('dialog', { name: '1 person lost their date' })).toBeVisible();
  await expect(
    dialog.getByText(
      '1 person in this list said no or withdrew, so we took their date away. To stop ads for them everywhere, put them on do not contact.',
    ),
  ).toBeVisible();
  await expect(findRows(page, leftOut)).toHaveText([
    'LineRowWhy it was left out',
    '2Cleo, CedarSaid no or withdrew, date taken away',
    '3Dan, DuneAlready in this list',
  ]);
  await expectAccessible(page);
});
