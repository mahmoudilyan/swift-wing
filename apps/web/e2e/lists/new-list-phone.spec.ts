import { expect, expectAccessible, phone, test } from './open-lists.ts';
import { editRule } from './rule-editor.ts';

test.use({ viewport: phone, hasTouch: true });

test('edits each rule on a page of its own, which the back button closes', async ({
  page,
  prepare,
}) => {
  await prepare.shareFilled();
  await page.goto('/lists/new');
  const rule = page.getByRole('dialog');
  await page.getByRole('button', { name: 'Job title is any of Choose values' }).tap();
  await expect(rule.getByRole('heading', { name: 'Job title' })).toBeFocused();
  await expect(page).toHaveURL(/\?rule=/);
  await editRule(page, rule, { values: ['Plant manager'] });
  await expectAccessible(page);
  await page.goBack();
  await expect(rule).toHaveCount(0);
  await expect(page).toHaveURL('/lists/new');
  const card = page.getByRole('button', { name: 'Job title is any of Plant manager' });
  await expect(card).toBeFocused();
  await expect(page.getByText('80 people match').last()).toBeVisible();
  await expect(page.getByText('80 credits of 9,354')).toBeVisible();

  await page.getByRole('button', { name: 'Match all of these' }).tap();
  await expect(page.getByRole('button', { name: 'Match any of these' })).toBeVisible();
  await page.getByRole('button', { name: 'Add rule' }).tap();
  await editRule(page, rule, { field: 'Country', values: ['Germany'] });
  await rule.getByRole('button', { name: 'Done' }).tap();
  await expect(rule).toHaveCount(0);
  await page.getByRole('button', { name: 'Country is any of Germany' }).tap();
  await rule.getByRole('button', { name: 'Take out this rule' }).tap();
  await expect(rule).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Country/ })).toHaveCount(0);
  await expectAccessible(page);
});

test('goes to the missing name, then adds the people', async ({ page, prepare }) => {
  await prepare.fill();
  await page.goto('/lists/new');
  await page.getByRole('button', { name: /^Job title/ }).tap();
  await editRule(page, page.getByRole('dialog'), { values: ['Plant manager'] });
  await page.getByRole('button', { name: 'Done' }).tap();
  await page.getByRole('button', { name: 'Add 80 people' }).tap();
  const name = page.getByRole('textbox', { name: 'List name' });
  await expect(name).toBeFocused();
  await expect(name).toBeInViewport();
  await expect(name).toHaveAccessibleDescription('Enter a list name.');
  await name.fill('From a phone');
  await page.getByRole('textbox', { name: 'People to add' }).fill('1');
  await page.getByRole('button', { name: 'Add 1 person' }).tap();
  await expect(page.getByRole('heading', { level: 1, name: 'From a phone' })).toBeVisible();
});

test('marks the rule that leaves nobody', async ({ page, prepare }) => {
  await prepare.shareFilled();
  await page.goto('/lists/new');
  const rule = page.getByRole('dialog');
  await page.getByRole('button', { name: /^Job title/ }).tap();
  await editRule(page, rule, { values: ['Plant manager'] });
  await rule.getByRole('button', { name: 'Done' }).tap();
  await page.getByRole('button', { name: 'Add rule' }).tap();
  await editRule(page, rule, {
    field: 'Company size',
    comparison: 'is between',
    from: '9000000',
    to: '9500000',
  });
  await rule.getByRole('button', { name: 'Done' }).tap();

  await expect(page.getByRole('button', { name: /Company size.*Leaves nobody/ })).toBeVisible();
  await expect(page.getByText('0 people match', { exact: true }).last()).toBeVisible();
  await expect(page.getByRole('button', { name: /^Add \d/ })).toBeDisabled();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Take out Company size' }).tap();
  await expect(page.getByText('80 people match').first()).toBeVisible();
});
