import { expect } from '@playwright/test';
import type { FileChooser, Page } from '@playwright/test';

export type ChosenFile = Parameters<FileChooser['setFiles']>[0];

export async function chooseFile(page: Page, file: ChosenFile) {
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page
      .getByRole('dialog')
      .getByRole('button', { name: /^Choose a/ })
      .click(),
  ]);
  await chooser.setFiles(file);
}

export async function openImport(page: Page) {
  await page.goto('/lists/import');
  await expect(page.getByRole('dialog').getByRole('heading')).toBeFocused();
}

export async function importMore(page: Page, content: string) {
  await page.getByRole('link', { name: 'Import leads' }).click();
  await chooseFile(page, {
    name: 'more.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(content),
  });
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: /^Import \d/ }).click();
  await dialog.getByRole('link', { name: 'Open list' }).click();
  await expect(dialog).toHaveCount(0);
}

export async function importLeads(
  page: Page,
  { content, name }: { content: string; name: string },
) {
  await openImport(page);
  await chooseFile(page, {
    name: 'leads.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(content),
  });
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'List name' }).fill(name);
  await dialog.getByRole('button', { name: /^Import \d/ }).click();
  await dialog.getByRole('link', { name: 'Open list' }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}
