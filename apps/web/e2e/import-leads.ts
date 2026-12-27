import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';

export async function importLeads(
  page: Page,
  { content, name }: { content: string; name: string },
) {
  await page.goto('/lists/new');
  const button = page.getByRole('button', { name: 'CSV file' });
  await expect(async () => {
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser', { timeout: 1000 }),
      button.click({ timeout: 1000 }),
    ]);
    await chooser.setFiles({
      name: 'leads.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(content),
    });
  }).toPass();
  await expect(page.getByRole('heading', { name: 'Check your columns' })).toBeVisible();
  await page.getByRole('textbox', { name: 'List name' }).fill(name);
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await page.getByRole('link', { name: 'Open list' }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}
