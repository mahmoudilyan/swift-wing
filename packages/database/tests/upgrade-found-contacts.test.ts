import { leadKeys } from '@swift-wing/shared';
import type { LeadValues } from '@swift-wing/shared';
import { expect, onTestFinished, test } from 'vitest';
import { createDatabase, isDoNotContact } from '../src/index.ts';
import { foundContacts } from '../src/schema/index.ts';
import { findFoundContacts } from '../src/queries/found-contacts.ts';
import type { Contact } from '../src/queries/contact-hash.ts';
import { openOldServer } from './old-server.ts';

const beforeOrigins = 25;
const beforeFoundContacts = 27;
const found = { field: 'work_email', outcome: 'accepted' };
const emailOf = (value: string) => ({
  ...{ ...found, output: 'work_email', value, endpointId: 'finder' },
});
const phoneOf = (value: string) => ({
  ...{ ...found, field: 'phone', output: 'phone_number', value, endpointId: 'dialer' },
});

async function openServer(count = beforeOrigins) {
  const server = await openOldServer(count);
  const { database, close } = createDatabase(server.connectionString, () => undefined);
  onTestFinished(() => close());
  const workspaceId = await server.addWorkspace();
  return {
    ...{ ...server, database, workspaceId, strangerId: await server.addWorkspace() },
    readSource: async (kind: Contact['kind'], value: string, country?: string) => {
      const contact = { kind, value, ...(country === undefined ? {} : { country }) };
      const [known] = await findFoundContacts(database, workspaceId, [contact]);
      return known?.source;
    },
    checkEmail: async (email: string) => {
      await server.client.query(
        `insert into email_checks (workspace_id, email, verification) values ($1, $2, 'verified')`,
        [workspaceId, email],
      );
    },
  };
}

test('remembers emails, phones and founder names that were found before', async () => {
  const server = await openServer();
  const { addList, addLookup, addRow, checkEmail, readSource, workspaceId } = server;
  const sheetId = await addList(workspaceId);
  const rowId = await addRow(sheetId, { notes: 'Noor' });
  await addLookup(rowId, emailOf('A.da@gmail.com'));
  await addLookup(rowId, { ...emailOf('refused@acme.com'), outcome: 'rejected' });
  await addLookup(rowId, phoneOf('+966500000101'));
  await addLookup(rowId, { ...emailOf('Ada Lane'), output: 'founder_name', endpointId: 'namer' });
  const own = { output: 'personal_email', endpointId: 'mailbox' };
  await addLookup(rowId, { ...emailOf('lane@gmail.com'), ...own });
  await checkEmail('checked@acme.com');

  await server.upgrade();

  expect(await readSource('email', 'ada@gmail.com')).toBe('finder');
  expect(await readSource('email', 'refused@acme.com')).toBeUndefined();
  expect(await readSource('email', 'Lane@gmail.com')).toBe('mailbox');
  expect(await readSource('email', 'checked@acme.com')).toBe('unknown');
  expect(await readSource('phone', '00966500000101')).toBe('dialer');
  expect(await readSource('name', 'ada  LANE')).toBe('namer');
  const stored = JSON.stringify(await server.database.select().from(foundContacts));
  expect(stored).not.toMatch(/lane|acme|966500000101/i);
  expect(await server.database.$count(foundContacts)).toBe(5);
});

test('remembers what the searches added, also in deleted columns and for WhatsApp', async () => {
  const server = await openServer();
  const { addBuild, addList, addRow, client, readSource, workspaceId } = server;
  const storesId = await addList(workspaceId, { source: 'technology' });
  const shop = { name: 'Shop', work_email: 'shop@acme.com', phone: '+966500000101' };
  const store = await addRow(storesId, shop, { foundContacts: true });
  await client.query(
    `insert into sheet_columns (sheet_id, key, name, kind, position)
      values ($1, 6, 'WhatsApp', 'text', 6)`,
    [storesId],
  );
  await client.query(
    `update sheet_rows set "values" = "values" || '{"6": "+966500000102"}' where id = $1`,
    [store],
  );
  await client.query(
    `update sheet_columns set deleted_at = now() where sheet_id = $1 and field = 'work_email'`,
    [storesId],
  );
  const peopleId = await addList(workspaceId);
  await addBuild(peopleId, 'people', '2026-12-01', '2026-12-03');
  await addRow(peopleId, { name: 'Omar Said', country: 'Egypt' });
  await addRow(await addList(workspaceId), { name: 'Own Person', phone: '+966500000109' });

  await server.upgrade();

  expect(await readSource('email', 'shop@acme.com')).toBe('store_catalog');
  expect(await readSource('phone', '+966500000101')).toBe('store_catalog');
  expect(await readSource('phone', '+966500000102')).toBe('store_website');
  expect(await readSource('name', 'Omar Said')).toBe('people_search');
  expect(await readSource('name', 'Shop')).toBeUndefined();
  expect(await readSource('name', 'Own Person')).toBeUndefined();
  expect(await readSource('phone', '+966500000109')).toBeUndefined();
});

test('leads that are there get the source too, in every spelling, and strangers do not', async () => {
  const server = await openServer();
  const { addBuild, addList, addLookup, addRow, readOrigins, strangerId, workspaceId } = server;
  const sheetId = await addList(workspaceId);
  const looked = await addRow(sheetId, { notes: 'Noor' });
  await addLookup(looked, emailOf('a.da@gmail.com'));
  await addLookup(looked, phoneOf('+966500000101'));
  const peopleId = await addList(workspaceId);
  await addBuild(peopleId, 'people', '2026-12-01', '2026-12-03');
  const searched = await addRow(peopleId, { name: 'Omar Said' });
  const national = await addRow(sheetId, { name: 'Old', phone: '0500000103', country: 'SA' });
  await addLookup(national, phoneOf('0500000103'), true);

  const ownId = await addList(workspaceId);
  const ada = { name: 'Ada', work_email: 'ADA@gmail.com' };
  const same = await addRow(ownId, { ...ada, phone: '00966 50 000 0101' });
  const local = await addRow(ownId, { name: 'OMAR said', phone: '0500000101', country: 'SA' });
  const abroad = await addRow(ownId, { name: 'Bob', phone: '0500000101', country: 'Germany' });
  const late = await addRow(ownId, { name: 'Cleo', phone: '+966500000103' });
  const stranger = await addRow(await addList(strangerId), { ...ada, phone: '+966500000101' });

  await server.upgrade();

  expect(await readOrigins(searched)).toEqual({ name: 'people_search' });
  expect(await readOrigins(same)).toEqual({ work_email: 'finder', phone: 'dialer' });
  expect(await readOrigins(local)).toEqual({ name: 'people_search' });
  await server.indexAll();
  expect(await readOrigins(same)).toEqual({ work_email: 'finder', phone: 'dialer' });
  expect(await readOrigins(local)).toEqual({ name: 'people_search', phone: 'dialer' });
  expect(await readOrigins(late)).toEqual({ phone: 'dialer' });
  for (const rowId of [abroad, stranger]) {
    expect(await readOrigins(rowId)).toEqual({});
  }
  const { rows } = await server.client.query(
    `select origins from leads where row_id = any($1::uuid[]) order by name`,
    [[local, late]],
  );
  expect(rows).toEqual([
    { origins: { phone: 'dialer' } },
    { origins: { name: 'people_search', phone: 'dialer' } },
  ]);
});

test('the index has the source at once, and a copy whose lead is gone makes no own lead found', async () => {
  const server = await openServer();
  const { addList, addLookup, addRow, addToIndex, client, readOrigins, readSource } = server;
  const sheetId = await addList(server.workspaceId);
  const looked = await addRow(sheetId, { notes: 'Noor' });
  await addLookup(looked, emailOf('a.da@gmail.com'));
  const own = await addRow(sheetId, { name: 'Ada', work_email: 'ada@gmail.com' });
  await addToIndex(own, 'Oman');
  const lost = await addRow(sheetId, { name: 'Bob', work_email: 'bob@acme.com' });
  const copiesId = await addList(server.workspaceId);
  const copy = await addRow(
    copiesId,
    { name: 'Bob', work_email: 'bob@acme.com', phone: '+4930123456' },
    { copyOf: lost },
  );
  await client.query('delete from sheet_rows where id = $1', [lost]);
  const second = await addRow(sheetId, {
    ...{ name: 'Bob', work_email: 'bob@acme.com', phone: '+4930123456' },
  });

  await server.upgrade();

  const { rows } = await client.query('select origins from leads where row_id = $1', [own]);
  expect(rows).toEqual([{ origins: { work_email: 'finder' } }]);
  await server.indexAll();
  const unknown = { name: 'unknown', work_email: 'unknown', phone: 'unknown' };
  expect(await readOrigins(copy)).toEqual(unknown);
  expect(await readOrigins(second)).toEqual({});
  expect(await readSource('email', 'bob@acme.com')).toBe('unknown');
  expect(await readSource('phone', '+4930123456')).toBe('unknown');
});

test('asks for every list again on a server that had the origins already', async () => {
  const server = await openServer(beforeFoundContacts);
  const { addList, addRow, client, workspaceId } = server;
  const sheetId = await addList(workspaceId);
  await addRow(sheetId, { name: 'Ada' });
  const deletedId = await addList(workspaceId);
  await client.query('update sheets set deleted_at = now() where id = $1', [deletedId]);
  await client.query('delete from lead_changes');

  await server.upgrade();

  const { rows } = await client.query(
    'select sheet_id as "sheetId", row_id as "rowId" from lead_changes',
  );
  expect(rows).toEqual([{ sheetId, rowId: null }]);
});

test('an entry on do not contact gets the phone of its lead after the upgrade', async () => {
  const server = await openServer(beforeFoundContacts);
  const { addList, addRow, client, workspaceId } = server;
  await client.query(
    `insert into do_not_contact (workspace_id, entry_id, kind, key)
      values ($1, gen_random_uuid(), 'email', 'ada@acme.com')`,
    [workspaceId],
  );
  const sheetId = await addList(workspaceId);
  await addRow(sheetId, { work_email: 'Ada@acme.com', phone: '0500000101', country: 'SA' });
  await addRow(sheetId, { work_email: 'bob@acme.com', phone: '+966500000102' });

  await server.upgrade();
  await server.indexAll();

  const { rows } = await client.query('select phone from do_not_contact_phones');
  expect(rows).toEqual([{ phone: '+966500000101' }]);
});

test('a name on do not contact is told apart by what its entry knew before the upgrade', async () => {
  const server = await openServer(beforeFoundContacts);
  await server.client.query(
    `insert into do_not_contact (workspace_id, entry_id, kind, key)
      select $1, entry_id::uuid, kind::person_key_kind, key
      from (values
        ('00000000-0000-4000-8000-000000000001', 'name_company', 'ada|acme'),
        ('00000000-0000-4000-8000-000000000001', 'email', 'ada@acme.com'),
        ('00000000-0000-4000-8000-000000000002', 'name_company', 'bob|acme')
      ) as old(entry_id, kind, key)`,
    [server.workspaceId],
  );

  await server.upgrade();

  const isBlocked = (lead: LeadValues) =>
    isDoNotContact(server.database, {
      ...{ workspaceId: server.workspaceId, leadKeys: leadKeys({ company: 'Acme', ...lead }) },
    });
  expect(await isBlocked({ name: 'Ada', work_email: 'other@acme.com' })).toBe(false);
  expect(await isBlocked({ name: 'Ada', linkedin_url: 'linkedin.com/in/ada' })).toBe(true);
  expect(await isBlocked({ name: 'Bob', work_email: 'bob@acme.com' })).toBe(true);
});

test('a phone in national spelling is known after the upgrade, also from a deleted list', async () => {
  const server = await openServer(beforeFoundContacts);
  const { addList, addLookup, addRow, client, readSource, workspaceId } = server;
  const deletedId = await addList(workspaceId);
  const deleted = await addRow(deletedId, { phone: '0500000101', country: 'SA' });
  const arabic = await addRow(deletedId, { phone: '٠٥٠٠٠٠٠١٠٢', country: 'SA' });
  await addRow(deletedId, { phone: 'call me' });
  await client.query(`update sheet_rows set origins = '{"4": "store_catalog"}'`);
  await client.query('update sheets set deleted_at = now() where id = $1', [deletedId]);
  const liveId = await addList(workspaceId);
  await addLookup(await addRow(liveId, { notes: 'Noor' }), phoneOf('0500000103'));
  const own = await addRow(liveId, { phone: '050 000 0101', country: 'SA' });

  await server.upgrade();
  await server.indexAll();

  expect(await server.readOrigins(deleted)).toEqual({ phone: 'store_catalog' });
  expect(await server.readOrigins(arabic)).toEqual({ phone: 'store_catalog' });
  expect(await readSource('phone', '0500000101', 'SA')).toBe('store_catalog');
  expect(await readSource('phone', '0500000102', 'SA')).toBe('store_catalog');
  expect(await readSource('phone', '0500000103', 'SA')).toBe('dialer');
  expect(await readSource('phone', '0500000104', 'SA')).toBeUndefined();
  expect(await server.readOrigins(own)).toEqual({ phone: 'store_catalog' });
  expect(await server.database.$count(foundContacts)).toBe(4);
});

test('remembers what has a source in a column without a field', async () => {
  const server = await openServer(beforeFoundContacts);
  const { addList, addRow, client, readSource, workspaceId } = server;
  const sheetId = await addList(workspaceId);
  const setSource = async (notes: string, source: string | null) => {
    const origins = source === null ? {} : { 5: source };
    await client.query('update sheet_rows set origins = $2 where id = $1', [
      await addRow(sheetId, { notes }),
      JSON.stringify(origins),
    ]);
  };
  await setSource('Omar@gmail.com', 'mailbox');
  await setSource('Omar Said', 'namer');
  await setSource('Sara Ali', 'people_search');
  await setSource('Own Person', null);

  await server.upgrade();

  expect(await readSource('email', 'omar@gmail.com')).toBe('mailbox');
  expect(await readSource('name', 'omar said')).toBe('namer');
  expect(await readSource('name', 'Sara Ali')).toBeUndefined();
  expect(await readSource('name', 'Own Person')).toBeUndefined();
});
