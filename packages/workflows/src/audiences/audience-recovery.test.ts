import { connectAccount } from '@swift-wing/connections/testing';
import { startClosing } from '@swift-wing/database';
import { expect, test } from 'vitest';
import { hash, hashEmails, openAudiences } from '../../tests/open-audiences.ts';

const audiences = await openAudiences();
const { access, createSynced, database, fake, query, sync } = audiences;

const ada = { name: 'Ada Lovelace', company: 'Engines', work_email: 'ada@engines.example' };
const grace = { name: 'Grace Hopper', company: 'Compilers', work_email: 'grace@compilers.example' };

function setPaused(audienceId: string, isPaused: boolean) {
  return query('update audiences set paused_at = case when $2 then now() end where id = $1', [
    audienceId,
    isPaused,
  ]);
}

test('somebody who opted out of a paused audience leaves after the next sign-in', async () => {
  const audience = await createSynced({ platform: 'meta', leads: [ada, grace] });
  const { audienceId, connectionId, targetId, workspaceId } = audience;
  await sync(targetId);
  await setPaused(audienceId, true);
  await audience.optOut(ada.work_email);
  await query(
    `update do_not_contact set created_at = now() - interval '1 hour' where workspace_id = $1`,
    [workspaceId],
  );
  await query(
    `update audience_targets set list_read_at = now() - interval '2 hours' where id = $1`,
    [targetId],
  );

  await sync(targetId, {
    change: (activities) => ({
      planOptOutRemovals: async (request) => {
        const plan = await activities.planOptOutRemovals(request);
        await startClosing(database, { workspaceId, connectionId, at: new Date() });
        return plan;
      },
    }),
  });
  expect(audience.readPeople()).toEqual([hashEmails([ada.work_email, grace.work_email])]);

  await connectAccount({ database, access, workspaceId, platform: 'meta' });
  await sync(targetId);

  expect(audience.readPeople()).toEqual([[hash(grace.work_email)]]);
});

test('a platform that cannot rename an audience still gets its people', async () => {
  const audience = await createSynced({ leads: [ada] });
  await sync(audience.targetId);
  await query('update audiences set name = $2 where id = $1', [audience.audienceId, 'Renamed']);
  await audience.leads.setEmail(0, 'countess@engines.example');
  await audience.request();
  const [made] = fake.listAudiences('linkedin').slice(-1);
  fake.interrupt({
    platform: 'linkedin',
    path: new RegExp(`^/rest/dmpSegments/${made?.id}$`),
    times: 1000,
    answer: { status: 503 },
  });

  await sync(audience.targetId);

  expect(await audience.readTargetRow()).toMatchObject({ status: 'matching', failure: null });
  expect(audience.readPeople()).toEqual([[hash('countess@engines.example')]]);
});

test('people sent again and refused still leave when they leave the list', async () => {
  const audience = await createSynced({ leads: [ada, grace] });
  const { targetId } = audience;
  await sync(targetId);
  await query(
    `update audience_members set sent_at = now() - interval '61 days' where target_id = $1`,
    [targetId],
  );
  const refused = { elements: [{ status: 400 }, { status: 400 }] };
  fake.interrupt({ platform: 'linkedin', path: /users/, answer: { status: 200, body: refused } });
  await audience.request('daily');
  await sync(targetId);

  await audience.leads.setDeleted(0, true);
  await audience.request();
  await sync(targetId);

  expect(audience.readPeople()).toEqual([[hash(grace.work_email)]]);
});
