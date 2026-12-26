import { MockActivityEnvironment } from '@temporalio/testing';
import { expect, test } from 'vitest';
import { createEnrichmentActivities } from './enrichment-activities.ts';

const { lookupProvider } = createEnrichmentActivities(
  new Map([['directory', (domain: string) => Promise.resolve(`hello@${domain}`)]]),
);

test('delegates to the requested provider', async () => {
  await expect(
    new MockActivityEnvironment().run(lookupProvider, {
      providerId: 'directory',
      domain: 'example.com',
    }),
  ).resolves.toBe('hello@example.com');
});

test('fails without retrying when the provider is unknown', async () => {
  await expect(
    new MockActivityEnvironment().run(lookupProvider, {
      providerId: 'missing',
      domain: 'example.com',
    }),
  ).rejects.toMatchObject({ type: 'UnknownProvider', nonRetryable: true });
});
