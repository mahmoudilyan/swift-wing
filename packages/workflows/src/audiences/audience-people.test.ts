import { randomUUID } from 'node:crypto';
import { addAudienceMember, addLeadsToDoNotContact, indexLeadChanges } from '@swift-wing/database';
import { expect, test } from 'vitest';
import { hash, hashEmails, openAudiences } from '../../tests/open-audiences.ts';

const audiences = await openAudiences();
const { createSynced, database, fake, query, readHistory, saveCountries, sync } = audiences;

const agreed = { agreed_to_ads_on: '2026-04-03', ads_agreement: 'Tick box in our plugin' };
const ada = { name: 'Ada Lovelace', company: 'Engines', work_email: 'ada@engines.example' };
const grace = { name: 'Grace Hopper', company: 'Compilers', work_email: 'grace@compilers.example' };
const officePhone = '+12127365000';
const everyWay = { name: true, email: true, phone: true };

function wasSent(text: string) {
  return fake.requests.some(({ body }) => body.includes(text));
}

test.each(['linkedin', 'meta', 'google_ads'] as const)(
  '%s never receives a detail Swiftwing found',
  async (platform) => {
    const found = { ...ada, phone: officePhone };
    const audience = await createSynced({ platform, match: everyWay, leads: [found, grace] });
    for (const field of ['name', 'work_email', 'phone'] as const) {
      await audience.leads.setFound(0, field);
    }

    await sync(audience.targetId);

    expect(audience.readPeople()).toEqual([[hash(grace.work_email)]]);
    for (const secret of [hash(ada.work_email), hash(officePhone), 'Lovelace']) {
      expect(wasSent(secret)).toBe(false);
    }
    expect(await audience.readTargetRow()).toMatchObject({ lead_count: 2, usable_count: 1 });
    expect((await audience.listSyncs())[0]).toMatchObject({ without_details_count: 1 });
  },
);

test('a country decides who is sent, and a date opens most of them', async () => {
  const audience = await createSynced({
    platform: 'meta',
    leads: [
      ada,
      { work_email: 'no-date@shop.example', country: 'Germany' },
      { work_email: 'date@shop.example', country: 'Germany', ...agreed },
      { work_email: 'egypt@shop.example', country: 'Egypt', ...agreed },
      { work_email: 'riyadh@shop.example', country: 'Saudi Arabia', ...agreed },
      { work_email: 'nowhere@shop.example', country: '' },
      { work_email: 'phone@shop.example', phone: '+966 50 000 0101' },
    ],
  });

  await sync(audience.targetId);

  expect(audience.readPeople()).toEqual([hashEmails([ada.work_email, 'date@shop.example'])]);
  expect((await audience.listSyncs())[0]).toMatchObject({ without_details_count: 5 });
});

test('the countries of the company decide at the next sync who stays', async () => {
  const dated = { ...grace, ...agreed };
  const audience = await createSynced({ platform: 'meta', leads: [ada, dated] });
  await sync(audience.targetId);
  expect(audience.readPeople()).toEqual([hashEmails([ada.work_email, grace.work_email])]);

  await saveCountries(audience.workspaceId, ['US', 'DE']);
  await audience.request();
  await sync(audience.targetId);
  expect(audience.readPeople()).toEqual([[hash(grace.work_email)]]);

  await query('delete from company_countries where workspace_id = $1', [audience.workspaceId]);
  await audience.request();
  await sync(audience.targetId);
  expect(audience.readPeople()).toEqual([[hash(grace.work_email)]]);
});

test('a lead added by a workflow follows the same rule', async () => {
  const audience = await createSynced({ platform: 'meta', leads: [ada, grace] });
  const { audienceId, workspaceId } = audience;
  const other = await createSynced({
    platform: 'meta',
    workspaceId,
    leads: [
      { work_email: 'no-date@shop.example', country: 'France' },
      { work_email: 'date@shop.example', country: 'France', ...agreed },
      { ...grace, country: 'Egypt' },
    ],
  });
  for (const rowId of await other.leads.rowIds()) {
    await database.transaction((transaction) =>
      addAudienceMember(transaction, { workspaceId, audienceId, rowId, workflowId: randomUUID() }),
    );
  }

  await sync(audience.targetId);

  expect(audience.readPeople()).toEqual([hashEmails([ada.work_email, 'date@shop.example'])]);
  expect(wasSent(hash(grace.work_email))).toBe(false);
});

test('a phone on do not contact is not sent, and the email of a colleague is', async () => {
  const audience = await createSynced({
    platform: 'meta',
    match: everyWay,
    leads: [
      { ...ada, phone: officePhone },
      { ...grace, phone: '+1 (212) 736-5000' },
    ],
  });
  await audience.optOut(grace.work_email);

  await sync(audience.targetId);

  expect(audience.readPeople()).toEqual([[hash(ada.work_email)]]);
  expect(wasSent(hash(officePhone.slice(1)))).toBe(false);
  expect(wasSent(hash(officePhone))).toBe(false);
});

test.each(['linkedin', 'meta', 'google_ads'] as const)(
  '%s gets no other lead of somebody on do not contact',
  async (platform) => {
    const names = { name: 'Tim Smith', company: 'Acme' };
    const audience = await createSynced({
      platform,
      match: everyWay,
      leads: [
        { ...names, work_email: 'tim @k.example' },
        { name: 'Timothy Jones', company: 'Birch', work_email: 'tim@k.example' },
        { ...names, phone: officePhone },
        grace,
      ],
    });
    const { sheetId, workspaceId } = audience;
    const rowIds = (await audience.leads.rowIds()).slice(0, 1);
    await addLeadsToDoNotContact(database, { workspaceId, sheetId, rowIds });

    await sync(audience.targetId);

    expect(audience.readPeople()).toEqual([[hash(grace.work_email)]]);
    for (const secret of [hash('tim@k.example'), hash(officePhone), 'Smith', 'Jones']) {
      expect(wasSent(secret)).toBe(false);
    }
  },
);

test.each(['linkedin', 'meta', 'google_ads'] as const)(
  '%s gets no lead by phone that shares the name of somebody on do not contact in another list',
  async (platform) => {
    const names = { name: 'Tim Smith', company: 'Acme' };
    const match = everyWay;
    const first = await createSynced({
      ...{ platform, match },
      leads: [{ ...names, work_email: 'tim@k.example' }],
    });
    while ((await indexLeadChanges(database)).hasMore) {
      await Promise.resolve();
    }
    await first.optOut('tim@k.example');
    const { workspaceId } = first;
    const leads = [{ ...names, phone: officePhone }, grace];
    const audience = await createSynced({ platform, match, workspaceId, leads });

    await sync(audience.targetId);

    expect(audience.readPeople()).toEqual([[hash(grace.work_email)]]);
    for (const secret of [hash(officePhone), hash(officePhone.slice(1)), 'Smith']) {
      expect(wasSent(secret)).toBe(false);
    }
  },
);

test('only the lead with a date gives the details of one person', async () => {
  const shared = { country: 'Germany', phone: '+49 30 901820' };
  const audience = await createSynced({
    platform: 'meta',
    match: everyWay,
    leads: [
      { ...ada, ...shared },
      { ...grace, ...shared, ...agreed },
    ],
  });

  await sync(audience.targetId);

  expect(wasSent(hash(grace.work_email))).toBe(true);
  expect(wasSent(hash(ada.work_email))).toBe(false);
  expect(await audience.readTargetRow()).toMatchObject({ lead_count: 2, usable_count: 1 });
});

test('planning that broke in the middle starts again and counts everybody once', async () => {
  const leads = Array.from({ length: 2500 }, (_, index) => ({
    work_email: `person${index}@kestrel.example`,
    phone: index === 0 ? '+1 212 736 5000' : '',
  }));
  const audience = await createSynced({ platform: 'meta', leads });
  await query('create sequence planned_pages');
  await query(
    `create function break_once() returns trigger language plpgsql as
       'begin if nextval(''planned_pages'') = 2 then raise exception ''It broke''; end if;
        return null; end'`,
  );
  await query(
    `create trigger break_once after insert on audience_members
       for each statement execute function break_once()`,
  );
  const workflowId = await sync(audience.targetId).finally(() =>
    query('drop trigger break_once on audience_members'),
  );

  const [pages] = await query<{ last_value: string }>('select last_value from planned_pages');
  expect(Number(pages?.last_value)).toBe(4);
  expect(audience.readPeople()[0]).toHaveLength(2500);
  expect(await audience.listSyncs()).toEqual([
    expect.objectContaining({ status: 'finished', added_count: 2500, without_details_count: 0 }),
  ]);
  const history = await readHistory(workflowId);
  for (const secret of [
    'kestrel.example',
    '2127365000',
    '736 5000',
    hash('person0@kestrel.example'),
  ]) {
    expect(history).not.toContain(secret);
  }
});
