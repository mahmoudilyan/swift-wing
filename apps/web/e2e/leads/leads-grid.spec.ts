import { changeAnswers, readRequests } from './example-api.ts';
import { exampleLeads, idOf } from './example-leads.ts';
import {
  answerList,
  emailColumnId,
  listAddress,
  listName,
  makeHead,
  ruthDetail,
  ruthId,
} from './example-lists.ts';
import { activePlace, expect, expectAccessible, findRow, test } from './open-leads.ts';

const answers = {
  ...answerList(makeHead()),
  [`GET ${listAddress}/rows/${ruthId}`]: { body: ruthDetail },
};

test('moves through the grid with the keyboard alone', async ({ page, open }) => {
  await open(answers, listAddress);
  const grid = page.getByRole('grid', { name: listName });
  await expect(grid).toHaveAttribute('aria-rowcount', '121');
  await expect(grid).toHaveAttribute('aria-colcount', '7');
  await page.getByRole('button', { name: 'Sort' }).focus();

  await page.keyboard.press('Tab');
  expect(await activePlace(page)).toBe('2:1');
  for (const [key, place] of [
    ['ArrowRight', '2:2'],
    ['ArrowDown', '3:2'],
    ['End', '3:7'],
    ['Home', '3:1'],
    ['ArrowUp', '2:1'],
    ['ArrowUp', '1:1'],
    ['ArrowRight', '1:2'],
    ['ArrowDown', '2:2'],
    ['ControlOrMeta+End', '121:7'],
    ['ControlOrMeta+Home', '2:1'],
    ['PageDown', '22:1'],
    ['PageUp', '2:1'],
  ] as const) {
    await page.keyboard.press(key);
    await expect.poll(() => activePlace(page), key).toBe(place);
  }
  expect(await page.getByRole('row').count()).toBeLessThan(100);

  await page.keyboard.press('ArrowRight');
  await page.mouse.move(800, 500);
  await page.mouse.wheel(0, 3000);
  await expect(findRow(page, 'Lead 110')).toBeVisible();
  expect(await activePlace(page)).toBe('2:2');
  await page.keyboard.press('ArrowDown');
  expect(await activePlace(page)).toBe('3:2');
  await expect(findRow(page, 'Sanaa Rahimi')).toBeInViewport();

  await page.keyboard.press('Tab');
  expect(await activePlace(page)).toBe('outside');
});

test('ticks leads one by one, in a range and all at once', async ({ page, open }) => {
  await open(answers, listAddress);
  await page.getByRole('gridcell', { name: '2 Select lead 2', exact: true }).click();
  await expect(findRow(page, 'Sanaa Rahimi')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('1 selected')).toBeVisible();

  await page
    .getByRole('gridcell', { name: '6 Select lead 6', exact: true })
    .click({ modifiers: ['Shift'] });
  await expect(page.getByText('5 selected')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Select every lead' })).toHaveJSProperty(
    'indeterminate',
    true,
  );
  await expectAccessible(page);

  await page.keyboard.press('Space');
  await expect(page.getByText('4 selected')).toBeVisible();
  await page.keyboard.press('Shift+ArrowDown');
  await expect(page.getByText('6 selected')).toBeVisible();
  await page.keyboard.press('ControlOrMeta+a');
  await expect(page.getByText('120 selected')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Select every lead' })).toBeChecked();
  await page.getByRole('button', { name: 'Clear' }).click();
  await expect(page.getByText('selected')).toHaveCount(0);
});

test('saves an edited cell and keeps what was typed when it cannot', async ({ page, open }) => {
  await open(answers, listAddress);
  const place = `PATCH ${listAddress}/rows/${idOf(1, 1)}/cells/${idOf(2, 2)}`;
  const cell = findRow(page, 'Judith Whitlock').getByRole('gridcell').nth(1);
  await cell.dblclick();
  const editor = page.getByRole('textbox', { name: 'Company for Judith Whitlock' });
  await expect(editor).toHaveValue('Alder & Rowe');
  await editor.fill('Alder');
  await page.keyboard.press('Enter');

  await expect(page.getByText('Not saved. Try again.')).toBeVisible();
  await expect(editor).toHaveValue('Alder');
  await expectAccessible(page);

  const [judith] = exampleLeads;
  await changeAnswers({
    [place]: {
      body: {
        lead: { ...judith, values: { ...judith?.values, 2: 'Alder' } },
        isDateDeleted: false,
      },
    },
  });
  await editor.focus();
  await page.keyboard.press('Enter');
  await expect(editor).toHaveCount(0);
  await expect(cell).toHaveText('Alder');
  expect((await readRequests(place)).at(-1)?.body).toEqual({ value: 'Alder' });
});

test('starts typing over a cell and gives up with Escape', async ({ page, open }) => {
  await open(answers, listAddress);
  await findRow(page, 'Judith Whitlock').getByRole('gridcell').nth(1).click();
  await page.keyboard.press('K');
  const editor = page.getByRole('textbox', { name: 'Company for Judith Whitlock' });
  await expect(editor).toHaveValue('K');
  await page.keyboard.press('Escape');
  await expect(editor).toHaveCount(0);
  await expect(findRow(page, 'Judith Whitlock')).toContainText('Alder & Rowe');
  expect(await activePlace(page)).toBe('2:3');
});

test('follows the active lead in the inspector', async ({ page, open }) => {
  await open(answers, listAddress);
  await findRow(page, 'Ruth Okafor').getByRole('gridcell', { name: 'ruth@ospreytile.co' }).click();
  const inspector = page.getByRole('complementary');
  await expect(inspector.getByRole('heading', { name: 'Ruth Okafor' })).toBeVisible();
  await expect(inspector).toContainText('Work email, lead 5');
  await expect(inspector).toContainText('Verified');
  await expect(inspector).toContainText('Total0.9 credits');
  await expect(page).toHaveURL(`${listAddress}/leads/${ruthId}?column=${emailColumnId}`);
  await expectAccessible(page);

  await inspector.getByRole('button', { name: 'Close' }).click();
  await expect(inspector).toHaveCount(0);
  await expect(page).toHaveURL(listAddress);
  expect(await activePlace(page)).toBe('6:5');

  await page.keyboard.press('Enter');
  await expect(inspector).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(inspector).toHaveCount(0);
  expect(await activePlace(page)).toBe('6:5');
});

test('offers what fits a lead and a column', async ({ page, open }) => {
  await open(answers, listAddress);
  await findRow(page, 'Ruth Okafor').getByRole('gridcell').first().click({ button: 'right' });
  const leadMenu = page.getByRole('menu', { name: 'Actions for Ruth Okafor' });
  await expect(leadMenu.getByRole('menuitem')).toHaveText(["Don't contact", 'Delete lead']);
  await page.keyboard.press('Escape');
  await expect(leadMenu).toHaveCount(0);

  await page.getByRole('columnheader', { name: 'Work email' }).getByRole('button').click();
  await expect(page.getByRole('menu', { name: 'Work email' }).getByRole('menuitem')).toHaveText([
    'Run Work email',
    'Pause run',
    'End run',
    'Retry 1 failed',
    'Sort A to Z',
    'Sort Z to A',
    'Filter this column',
    'Rename column',
    'Delete column',
  ]);
  await expectAccessible(page);
  await page.keyboard.press('Escape');
  expect(await activePlace(page)).toBe('1:5');
});
