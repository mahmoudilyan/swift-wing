import { randomUUID } from 'node:crypto';
import { readCompanyCountries } from '@swift-wing/database';
import {
  audienceDetailSchema,
  audienceListSchema,
  audienceOptionsSchema,
  estimateSchema,
} from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { z } from 'zod';
import { openAdsApi } from '../../tests/open-ads-api.ts';
import type { AdsWorkspace } from '../../tests/open-ads-api.ts';

const { database, openWorkspace, query } = await openAdsApi();
const missing = { error: 'Choose at least one country.', field: 'companyCountries' };
const match = { name: false, email: true, phone: false };
const buyers = [{ name: 'Ada Lovelace', company: 'Engines', work_email: 'ada@engines.example' }];

async function openAds(companyCountries: readonly string[] = []) {
  const workspace = await openWorkspace(undefined, { companyCountries });
  await workspace.connect('linkedin');
  const listId = await workspace.createList(buyers);
  const input = (change: Record<string, unknown> = {}) => ({
    ...{ requestId: randomUUID(), listId, name: `Buyers ${randomUUID()}`, match },
    ...{ platforms: ['linkedin'], hasPermission: true, hasGooglePermission: false },
    ...change,
  });
  return { ...workspace, input, listId };
}

async function readOptions(send: AdsWorkspace['send']) {
  return audienceOptionsSchema.parse((await send('GET', '/audiences/options')).body);
}

async function countAudiences(send: AdsWorkspace['send']) {
  return audienceListSchema.parse((await send('GET', '/audiences')).body).audiences.length;
}

test('the first audience needs a country, and any member can give it', async () => {
  const { input, sendAsMember, workspaceId } = await openAds();
  expect(await readOptions(sendAsMember)).toMatchObject({ companyCountries: null });

  for (const change of [{}, { companyCountries: [] }]) {
    const refused = await sendAsMember('POST', '/audiences', input(change));
    expect(refused).toMatchObject({ status: 422, body: missing });
  }
  const unknown = await sendAsMember('POST', '/audiences', input({ companyCountries: ['XX'] }));
  expect(unknown.status).toBe(400);
  expect(await countAudiences(sendAsMember)).toBe(0);

  const made = await sendAsMember('POST', '/audiences', input({ companyCountries: ['us', 'DE'] }));
  expect(made.status).toBe(201);
  expect(await readCompanyCountries(database, workspaceId)).toEqual(['DE', 'US']);
  expect(await readOptions(sendAsMember)).toMatchObject({ companyCountries: ['DE', 'US'] });
  expect((await sendAsMember('POST', '/audiences', input())).status).toBe(201);
});

test('the form never changes an answer that is stored', async () => {
  const { input, send, sendAsMember, workspaceId } = await openAds(['DE']);
  const change = { companyCountries: ['US'] };
  const words = 'The countries of your company are already saved: Germany.';

  const member = await sendAsMember('POST', '/audiences', input(change));
  const admin = await send('POST', '/audiences', input(change));

  expect(member).toMatchObject({
    status: 403,
    body: {
      ...{ code: 'admin_only', field: 'companyCountries' },
      error: `${words} Look at the numbers again, then save. Only an admin can change the countries, in the settings.`,
    },
  });
  expect(admin).toMatchObject({
    status: 409,
    body: {
      ...{ code: 'countries_stored', field: 'companyCountries' },
      error: `${words} Look at the numbers again, then save. You can change the countries in the settings.`,
    },
  });
  expect(await countAudiences(send)).toBe(0);

  const { id } = z
    .object({ id: z.uuid() })
    .parse((await sendAsMember('POST', '/audiences', input())).body);
  const settings = `/audiences/${id}/settings`;
  expect(await sendAsMember('POST', settings, input(change))).toMatchObject({
    status: 403,
    body: { code: 'admin_only' },
  });
  expect((await send('POST', settings, input(change))).status).toBe(409);
  expect(await readCompanyCountries(database, workspaceId)).toEqual(['DE']);
});

test('an audience without a stored answer asks for it before it is changed', async () => {
  const { input, sendAsMember, workspaceId } = await openAds(['DE']);
  const { id } = z
    .object({ id: z.uuid() })
    .parse((await sendAsMember('POST', '/audiences', input())).body);
  await query('delete from company_countries where workspace_id = $1', [workspaceId]);
  const read = async () =>
    audienceDetailSchema.parse((await sendAsMember('GET', `/audiences/${id}`)).body);
  expect(await read()).toMatchObject({ hasCompanyCountries: false });

  const change = (countries?: string[]) =>
    sendAsMember(
      'POST',
      `/audiences/${id}/settings`,
      input({ name: 'Changed', ...(countries && { companyCountries: countries }) }),
    );
  expect(await change()).toMatchObject({ status: 422, body: missing });
  expect((await read()).name).not.toBe('Changed');
  expect((await change(['FR'])).status).toBe(204);

  expect(await read()).toMatchObject({ name: 'Changed', hasCompanyCountries: true });
  expect(await readCompanyCountries(database, workspaceId)).toEqual(['FR']);
});

test('the estimate follows the chosen countries until an answer is stored', async () => {
  const { listId, saveCountries, send } = await openAds();
  const estimate = async (companyCountries?: string[]) => {
    const { body } = await send('POST', '/audiences/estimate', {
      ...{ listId, match, platforms: ['linkedin'] },
      ...(companyCountries && { companyCountries }),
    });
    return estimateSchema.parse(body).platforms.map(({ upTo }) => upTo);
  };

  expect(await estimate(['US'])).toEqual([1]);
  expect(await estimate(['EG', 'US'])).toEqual([0]);
  await saveCountries(['EG']);
  expect(await estimate(['US'])).toEqual([0]);
});
