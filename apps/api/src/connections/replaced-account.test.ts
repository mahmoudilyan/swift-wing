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

async function makeAudience({ send }: AdsWorkspace, listId: string, people: readonly string[]) {
  const requestId = randomUUID();
  const { status } = await send('POST', '/audiences', {
    ...{ requestId, listId, name: `Buyers ${requestId}`, platforms: ['linkedin'] },
    match: { name: false, email: true, phone: false },
  });
  expect(status).toBe(201);
  await query(
    `insert into audience_members (target_id, member_key, identifiers, state, sent_details, seen_in)
     select t.id, key, array[key], 'pending_remove', key, t.id from audience_targets t
     join audiences a on a.id = t.audience_id, unnest($2::text[]) as key where a.request_id = $1`,
    [requestId, people],
  );
}

async function openAudiences(audiences: readonly (readonly string[])[]) {
  const workspace = await openWorkspace();
  await workspace.connect('linkedin');
  const listId = await workspace.createList([{ work_email: 'ada@kestrel.example' }]);
  for (const people of audiences) {
    await makeAudience(workspace, listId, people);
  }
  return workspace;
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
  ['the same account keeps them', old.id, 3],
  ['another account forgets them', otherId, 0],
])(
  'the choice says how many people still have to leave the old account: %s',
  async (_, id, kept) => {
    const workspace = await openAudiences([['one', 'two'], ['one']]);
    await openAudiences([['one', 'two', 'three']]);
    await disconnect(workspace);

    const { replacesAccount, signInId } = await offerAccounts(workspace);
    expect(replacesAccount).toEqual({ ...old, audienceCount: 2, leavingCount: 3 });

    const path = `/connections/sign-ins/${signInId}/account`;
    expect((await workspace.send('POST', path, { accountId: id })).status).toBe(201);
    await disconnect(workspace);
    expect((await offerAccounts(workspace)).replacesAccount).toMatchObject({
      id,
      leavingCount: kept,
    });
  },
);
