import { expect, test } from 'vitest';
import { buildSiteScript } from './build-site-script.ts';

test('the script is small, whole and free of code from strings', async () => {
  const code = await buildSiteScript();
  expect(Buffer.byteLength(code)).toBeLessThan(4096);
  expect(code).toContain('siteScriptOptions');
  expect(code).not.toMatch(/\beval\b|\bnew Function\b|\bimport\b|\bexport\b/);
});
