import { randomUUID } from 'node:crypto';
import {
  completedSignInSchema,
  signInAccountsSchema,
  startedSignInSchema,
} from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { openAdsApi } from '../../tests/open-ads-api.ts';
import type { AdsWorkspace } from '../../tests/open-ads-api.ts';

const { approveSignIn, openWorkspace, query } = await openAdsApi();
const old = { id: '508211946', name: 'Kestrel Robotics EMEA' };
const otherId = '508377102';

async function makeAudience({ send }: AdsWorkspace, listId: string) {
  const requestId = randomUUID();
  const { status } = await send('POST', '/audiences', {
    ...{ requestId, listId, name: `Buyers ${requestId}`, platforms: ['linkedin'] },
    match: { name: false, email: true, phone: false },
  });
  expect(status).toBe(201);
  return requestId;
}

async function openAudiences(audiences: readonly (readonly string[])[]) {
  const workspace = await openWorkspace();
  await workspace.connect('linkedin');
  const listId = await workspace.createList([{ work_email: 'ada@kestrel.example' }]);
  for (const people of audiences) {
    const requestId = await makeAudience(workspace, listId);
    await query(
      `with made as (update audience_targets t set external_audience_id = a.request_id::text
         from audiences a where a.id = t.audience_id and a.request_id = $1 returning t.id)
       insert into audience_members (target_id, member_key, identifiers, state, sent_details, seen_in)
       select id, key, array[key], 'pending_remove', key, id from made, unnest($2::text[]) as key`,
      [requestId, people],
    );
  }
  return { ...workspace, listId };
}

async function disconnect({ workspaceId }: AdsWorkspace) {
  await query(
    `update connections set status = 'closed', closed_at = now(), access_token = null,
     refresh_token = null where workspace_id = $1`,
    [workspaceId],
  );
}

async function offerAccounts({ send }: AdsWorkspace) {
  const started = await send('POST', '/connections/linkedin/sign-ins', { returnTo: '/ads' });
  const { url } = startedSignInSchema.parse(started.body);
  const callback = { platform: 'linkedin', ...(await approveSignIn(url)) };
  const completed = await send('POST', '/connections/sign-ins/complete', callback);
  const { signInId } = completedSignInSchema.parse(completed.body);
  const { body } = await send('GET', `/connections/sign-ins/${signInId}/accounts`);
  return { signInId, ...signInAccountsSchema.parse(body) };
}

test.each([
  ['the same account keeps them', old.id, { stayingCount: 2, leavingCount: 3 }],
  ['another account forgets them', otherId, { stayingCount: 0, leavingCount: 0 }],
])(
  'the choice says how many people still have to leave the old account: %s',
  async (_, id, kept) => {
    const workspace = await openAudiences([['one', 'two'], ['one']]);
    await openAudiences([['one', 'two', 'three']]);
    await disconnect(workspace);

    const { replacesAccount, signInId } = await offerAccounts(workspace);
    expect(replacesAccount).toEqual({
      ...old,
      ...{ audienceCount: 2, stayingCount: 2, leavingCount: 3 },
    });

    const path = `/connections/sign-ins/${signInId}/account`;
    expect((await workspace.send('POST', path, { accountId: id })).status).toBe(201);
    await disconnect(workspace);
    expect((await offerAccounts(workspace)).replacesAccount).toMatchObject({
      id,
      audienceCount: 2,
      ...kept,
    });
  },
);

test('an audience that was never made is made again, but does not stay in the old account', async () => {
  const workspace = await openAudiences([['one']]);
  await makeAudience(workspace, workspace.listId);
  await disconnect(workspace);

  expect((await offerAccounts(workspace)).replacesAccount).toEqual({
    ...old,
    ...{ audienceCount: 2, stayingCount: 1, leavingCount: 1 },
  });
});

test('audiences that were removed but that the platform kept are named too', async () => {
  const workspace = await openAudiences([['one', 'two']]);
  await query(
    `update audience_targets set removed_at = now(), remove_failure = 'in_use'
     where workspace_id = $1`,
    [workspace.workspaceId],
  );
  await disconnect(workspace);

  expect((await offerAccounts(workspace)).replacesAccount).toEqual({
    ...old,
    ...{ audienceCount: 0, stayingCount: 1, leavingCount: 2 },
  });
});
