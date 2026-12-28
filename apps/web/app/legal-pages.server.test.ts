import { afterEach, expect, test, vi } from 'vitest';

const termsUrl = 'https://example.com/terms';
const privacyUrl = 'https://example.com/privacy';

async function readLegalPages() {
  vi.resetModules();
  const { findLegalPages } = await import('./legal-pages.server.ts');
  return findLegalPages();
}

afterEach(() => {
  vi.unstubAllEnvs();
});

test('names both pages when both are set', async () => {
  vi.stubEnv('TERMS_URL', termsUrl);
  vi.stubEnv('PRIVACY_URL', privacyUrl);

  await expect(readLegalPages()).resolves.toEqual({ privacyUrl, termsUrl });
});

test.each([
  ['TERMS_URL', termsUrl],
  ['PRIVACY_URL', privacyUrl],
])('claims nothing when only %s is set', async (name, address) => {
  vi.stubEnv('TERMS_URL', undefined);
  vi.stubEnv('PRIVACY_URL', undefined);
  vi.stubEnv(name, address);

  await expect(readLegalPages()).resolves.toBeNull();
});
