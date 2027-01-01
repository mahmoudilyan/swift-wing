import { expect, expectAccessible, findRows, test } from './open-lists.ts';
import { editRule, findMatches, findRule } from './rule-editor.ts';

const people = 'The first who match';

test('counts while rules change, and makes a list that fills itself', async ({ page, prepare }) => {
  await prepare.fill();
  await page.goto('/lists/new');
  const create = page.getByRole('button', { name: 'Create list' });
  await expect(findMatches(page)).toHaveText('Add a rule to see who matches.');
  await expect(create).toBeDisabled();
  await expect(page.getByText('There is nobody to add yet.')).toBeVisible();
  await expectAccessible(page);

  await editRule(page, findRule(page, 1), { values: ['Plant manager'] });
  await expect(findMatches(page)).toHaveText('80 people match');
  await expect(page.getByText('people match. The first 14 are below.')).toBeVisible();
  await expect(findRows(page, people)).toHaveCount(15);
  await expect(page.getByRole('textbox', { name: 'People to add' })).toHaveValue('80');
  await expect(page.getByText('8 credits', { exact: true })).toBeVisible();
  await expect(page.getByText('0.1 for each person. 935.4 left.')).toBeVisible();
  await expectAccessible(page);

  await create.click();
  await expect(page.getByText('Enter a list name.')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'List name' })).toBeFocused();
  await page.keyboard.type('Plant managers');
  await page.getByRole('textbox', { name: 'People to add' }).fill('81');
  await create.click();
  await expect(page.getByText('Only 80 people match.')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'People to add' })).toBeFocused();
  await expectAccessible(page);
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type('20');
  await create.click();

  await expect(page.getByRole('heading', { level: 1, name: 'Plant managers' })).toBeVisible();
  await expect(async () => {
    await page.goto('/lists');
    await expect(findRows(page).nth(1)).toHaveText(
      'Plant managersPeople search20Not runJust now2',
      {
        timeout: 1000,
      },
    );
  }).toPass();
  await expect(page.getByText('933.4 credits left')).toBeVisible();
});

test.describe('finding new people', () => {
  test.beforeEach(async ({ page, prepare }) => {
    await prepare.shareFilled();
    await page.goto('/lists/new');
  });

  test('names the rule that leaves nobody, and takes it out', async ({ page }) => {
    await editRule(page, findRule(page, 1), { values: ['Plant manager'] });
    await page.getByRole('button', { name: 'Add rule' }).click();
    await expect(findRule(page, 2).getByRole('combobox', { name: 'Field' })).toBeFocused();
    await editRule(page, findRule(page, 2), {
      field: 'Company size',
      comparison: 'is between',
      from: '9000000',
      to: '9500000',
    });

    await expect(findMatches(page)).toHaveText(
      '0 people match. Company size leaves nobody. Without that rule, 80 people match. Take it out, or try a smaller size.',
    );
    await expect(findRule(page, 2).getByRole('textbox', { name: 'Largest size' })).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    await expect(page.getByRole('button', { name: 'Create list' })).toBeDisabled();
    await expectAccessible(page);

    await page.getByRole('button', { name: 'Take out Company size' }).last().click();
    await expect(findMatches(page)).toHaveText('80 people match');
    await expect(findRule(page, 2)).toHaveCount(0);
    await expect(page.locator(':focus')).toHaveText('80people match. The first 14 are below.');
  });

  test('works with a keyboard alone, and keeps the focus where the work is', async ({ page }) => {
    const first = findRule(page, 1).getByLabel('Values', { exact: true });
    await first.focus();
    await page.keyboard.type('Plant manager, Buyer,');
    await expect(findRule(page, 1).getByRole('button', { name: /^Remove/ })).toHaveCount(2);
    await page.keyboard.press('Backspace');
    await expect(findRule(page, 1).getByRole('button', { name: /^Remove/ })).toHaveCount(1);

    await page.getByRole('button', { name: 'Add group' }).focus();
    await page.keyboard.press('Enter');
    await expect(findRule(page, 2).getByRole('combobox', { name: 'Field' })).toBeFocused();
    await findRule(page, 2).getByRole('button', { name: 'Take out Job title' }).focus();
    await page.keyboard.press('Enter');
    await expect(
      findRule(page, 1).getByRole('button', { name: 'Take out Job title' }),
    ).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Add rule' })).toBeFocused();
    await expect(findMatches(page)).toHaveText('Add a rule to see who matches.');
  });

  test('takes a typed value along when the next press is somewhere else', async ({ page }) => {
    const rule = findRule(page, 1);
    await editRule(page, rule, { values: ['Head of production', 'Operations manager'] });
    await rule.getByLabel('Values', { exact: true }).pressSequentially('Plant manager');
    await page.getByRole('button', { name: 'Add rule' }).click();

    await expect(rule.getByRole('button', { name: 'Remove Plant manager' })).toBeVisible();
    await expect(findRule(page, 2)).toBeVisible();
  });

  test('keeps the last people in sight while it counts again', async ({ page }) => {
    await editRule(page, findRule(page, 1), { values: ['Plant manager'] });
    await expect(findMatches(page)).toHaveText('80 people match');
    const counting = page.getByRole('region', { name: 'Who matches' }).getByText('Counting');
    const answer = Promise.withResolvers<true>();
    await page.route('**/lists/new/preview*', async (route) => {
      await answer.promise;
      await route.continue();
    });
    await editRule(page, findRule(page, 1), { values: ['Buyer'] });
    await expect(counting).toBeVisible();
    await expect(findRows(page, people)).toHaveCount(15);
    await expect(page.getByRole('button', { name: 'Create list' })).toBeDisabled();
    await expectAccessible(page);
    answer.resolve(true);
    await expect(counting).toHaveCount(0);
    await expect(findMatches(page)).toHaveText(/^[\d,]+ people match$/);
  });

  test('shows no table without rows while it counts again after nobody', async ({ page }) => {
    await editRule(page, findRule(page, 1), { values: ['Lighthouse keeper of the moon'] });
    await expect(findMatches(page)).toHaveText(/^0 people match\. Job title matches nobody\./);
    const counting = page.getByRole('region', { name: 'Who matches' }).getByText('Counting');
    const answer = Promise.withResolvers<true>();
    await page.route('**/lists/new/preview*', async (route) => {
      await answer.promise;
      await route.continue();
    });
    await editRule(page, findRule(page, 1), { values: ['Plant manager'] });
    await expect(counting).toBeVisible();
    await expect(page.getByRole('region', { name: people, exact: true })).toHaveCount(0);
    answer.resolve(true);
    await expect(findMatches(page)).toHaveText('80 people match');
    await expect(findRows(page, people)).toHaveCount(15);
  });

  test('asks again after a failure', async ({ page }) => {
    await page.route('**/lists/new/preview*', (route) => route.abort());
    await editRule(page, findRule(page, 1), { values: ['Plant manager'] });
    await expect(findMatches(page)).toHaveText('We could not count the people.');
    await expect(page.getByRole('button', { name: 'Create list' })).toBeDisabled();
    await expectAccessible(page);
    await page.unroute('**/lists/new/preview*');
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(findMatches(page)).toHaveText('80 people match');
  });
});

test('makes a list of the leads somebody already has, which stays up to date', async ({
  page,
  prepare,
}) => {
  await prepare.fill();
  await page.goto('/lists/new?source=leads');
  await expect(page.getByText('498 leads in 5 lists, at no cost')).toBeVisible();
  await editRule(page, findRule(page, 1), { field: 'Work email', comparison: 'is not empty' });
  await expect(findMatches(page)).toHaveText('30 leads match');
  await expect(findRows(page, people)).toHaveCount(11);
  await page.getByRole('button', { name: 'Add rule' }).click();
  await editRule(page, findRule(page, 2), {
    field: 'List',
    comparison: 'is not',
    values: ['Trade show contacts'],
  });
  await expect(findMatches(page)).toHaveText('23 leads match');
  await expect(page.getByText('These leads are already yours.')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'People to add' })).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: /^Add new leads that match/ })).toBeChecked();
  await expectAccessible(page);

  await page.getByRole('textbox', { name: 'List name' }).fill('With an email');
  await page.getByRole('button', { name: 'Create list' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'With an email' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Import leads' })).toBeDisabled();
  await page.goto('/lists');
  await expect(findRows(page).filter({ hasText: 'With an email' })).toHaveText(
    'With an emailYour leads, live2323Just now0',
  );
});

test('keeps the rules of each source while the page is open', async ({ page, prepare }) => {
  await prepare.clear();
  await page.goto('/lists/new');
  await editRule(page, findRule(page, 1), { values: ['Plant manager'] });
  await page.getByText('Your leads').click();
  await expect(findMatches(page)).toHaveText(
    'You have no leads yet. Search for new people, or import a CSV.',
  );
  await expectAccessible(page);
  await page.getByText('New people', { exact: true }).click();
  await expect(
    findRule(page, 1).getByRole('button', { name: 'Remove Plant manager' }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Discard' }).click();
  await expect(page).toHaveURL('/lists');
});

test('starts with an empty list, and finds people for it', async ({ page, prepare }) => {
  await prepare.clear();
  await page.goto('/lists/new');
  const opener = page.getByRole('button', { name: 'Start with an empty list' });
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'Start with an empty list' });
  const name = dialog.getByRole('textbox', { name: 'List name' });
  await expect(name).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog.getByText('Enter a list name.')).toBeVisible();
  await expectAccessible(page);
  await page.keyboard.press('Escape');
  await expect(opener).toBeFocused();
  await page.keyboard.press('Enter');
  await name.fill('By hand');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'By hand' })).toBeVisible();
  await expect(page.getByRole('columnheader')).toHaveText([
    'Name',
    'Company',
    'Job title',
    'Credits',
  ]);

  await page.getByRole('link', { name: 'Find people' }).click();
  await expect(page).toHaveTitle('Find people for By hand | Swiftwing');
  await expect(page.getByRole('radiogroup')).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'List name' })).toHaveCount(0);
  await editRule(page, findRule(page, 1), { values: ['Plant manager'] });
  await page.getByRole('textbox', { name: 'People to add' }).fill('5');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Add 5 people' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'By hand' })).toBeVisible();
  await expect(page.getByRole('rowheader')).toHaveCount(5, { timeout: 15_000 });
  await expect(page.getByText('5 leads', { exact: true }).first()).toBeVisible();
});

test('says when more people are asked for than the credits left can pay', async ({
  page,
  prepare,
}) => {
  await prepare.clear();
  await page.goto('/lists/new');
  await editRule(page, findRule(page, 1), { values: ['Plant manager'] });
  await expect(findMatches(page)).toHaveText('80 people match');
  await page.getByRole('textbox', { name: 'List name' }).fill('Too many');
  await page.getByRole('textbox', { name: 'People to add' }).fill('10001');
  await page.getByRole('button', { name: 'Create list' }).click();
  await expect(
    page.getByText('You have 1,000 credits left, enough for 10,000 people.'),
  ).toBeVisible();
});

test('does not promise new people where nobody can be found', async ({ page, prepare }) => {
  await prepare.turnSearchOff();
  await page.goto('/lists/new');
  await expect(findMatches(page)).toHaveText('Finding people is not set up on this server.');
  await editRule(page, findRule(page, 1), { values: ['Plant manager'] });
  await expect(findMatches(page)).toHaveText('Finding people is not set up on this server.');
  await expect(page.getByRole('button', { name: 'Create list' })).toBeDisabled();
  await expectAccessible(page);
});

test('hides lists that keep themselves up to date from new people', async ({ page, prepare }) => {
  await prepare.shareFilled();
  await page.goto('/lists');
  await page.getByRole('link', { name: 'Verified emails, every list' }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Verified emails, every list' }),
  ).toBeVisible();
  const id = new URL(page.url()).pathname.split('/').at(-1) ?? '';

  expect((await page.goto(`/lists/new?into=${id}`))?.status()).toBe(404);
});
