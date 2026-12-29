import { connectionsSchema } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { openAdsApi } from '../../tests/open-ads-api.ts';

const { openWorkspace } = await openAdsApi({ platforms: ['meta'] });

test('offers only the platforms with keys on this server', async () => {
  const { send } = await openWorkspace();

  const response = await send('GET', '/connections');
  const { platforms } = connectionsSchema.parse(response.body);
  const linkedin = await send('POST', '/connections/linkedin/sign-ins', { returnTo: '/ads' });
  const meta = await send('POST', '/connections/meta/sign-ins', { returnTo: '/ads' });

  expect(response.headers['cache-control']).toBe('no-store');
  expect(platforms.map(({ platform, state }) => [platform, state])).toEqual([
    ['linkedin', 'not_set_up'],
    ['meta', 'not_connected'],
    ['google_ads', 'not_set_up'],
    ['hubspot', 'not_set_up'],
    ['slack', 'not_set_up'],
    ['calendly', 'not_set_up'],
  ]);
  expect(linkedin.status).toBe(409);
  expect(linkedin.body).toMatchObject({ error: "LinkedIn isn't set up on this server." });
  expect(meta.status).toBe(201);
});
