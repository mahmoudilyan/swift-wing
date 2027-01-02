import type { ImportColumn } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import {
  answer,
  company,
  date,
  how,
  importFile,
  name,
  readLeads,
} from '../../tests/import-agreement-file.ts';
import { openListApi } from '../../tests/open-list-api.ts';
import type { TestWorkspace } from '../../tests/open-list-api.ts';

const { database, openWorkspace } = await openListApi();
const people = ['Ada', 'Bob', 'Cleo', 'Dan', 'Eve', 'Fay'];

async function openDatedList(workspace: TestWorkspace) {
  const lines = people.map((person) => `${person},${person} shop,2026-04-03`);
  const { listId } = await importFile(workspace, ['Name,Company,Agreed to ads on', ...lines], {
    columns: [name, company, date(2)],
    agreement: { how: 'Form' },
  });
  return listId;
}

async function readDated(workspace: TestWorkspace, listId: string) {
  const leads = await readLeads(database, workspace, listId);
  return leads?.flatMap((lead) => ('Agreed to ads on' in lead ? [lead['Name']] : []));
}

test('a clear no or a withdrawal in the file takes the date and the answer away', async () => {
  const workspace = await openWorkspace();
  const listId = await openDatedList(workspace);

  const result = await importFile(
    workspace,
    [
      'Name,Company,Ads consent date,How,Consent withdrawn on,Consent expires on,Status',
      'Ada,Ada shop,2026-09-03,No,,,',
      'Bob,Bob shop,2026-04-03,,13/05/2026,,',
      'Cleo,Cleo shop,2026-04-03,,,2026-06-01,',
      'Dan,Dan shop,,,,,Unsubscribed',
      'Eve,Eve shop,withdrawn,,,,',
      'Fay,Fay shop,2026-04-03,,Not withdrawn,2099-01-01,Subscribed',
    ],
    { columns: [name, company, date(2), answer(3)], listId, agreement: { how } },
  );

  expect(result).toMatchObject({
    ...{ takenDateCount: 5, keptDateCount: 0, unreadDateCount: 0, updatedCount: 0 },
  });
  expect(await readDated(workspace, listId)).toEqual(['Fay']);
  expect((await readLeads(database, workspace, listId))?.[0]).toEqual({
    Name: 'Ada',
    Company: 'Ada shop',
  });
});

test('an unticked column takes no date away, and neither does an older file', async () => {
  const workspace = await openWorkspace();
  const listId = await openDatedList(workspace);
  const columns = [name, company, date(2)];
  const take = async (lines: string[], ignored: number[] = []) => {
    const header = 'Name,Company,Ads consent date,Ads consent,Consent withdrawn on';
    const result = await importFile(workspace, [header, ...lines], {
      ...{ columns, listId, agreement: { how, ignored } },
    });
    return result.takenDateCount;
  };

  expect(await take(['Ada,Ada shop,2026-04-03,No,'], [3])).toBe(0);
  expect(await take(['Ada,Ada shop,2026-03-01,No,', 'Bob,Bob shop,,Yes,2026-04-01'])).toBe(0);
  expect(await readDated(workspace, listId)).toEqual(people);
  expect(await take(['Ada,Ada shop,2026-03-01,No,', 'Bob,Bob shop,,Yes,2026-04-04'])).toBe(1);
  expect(await readDated(workspace, listId)).toEqual(people.filter((person) => person !== 'Bob'));
});

test('several rows of one person: the no wins unless a later agreement has its answer', async () => {
  const workspace = await openWorkspace();
  const listId = await openDatedList(workspace);

  const result = await importFile(
    workspace,
    [
      'Name,Company,Ads consent date,How',
      'Ada,Ada shop,2026-05-01,No',
      'Ada,Ada shop,2026-04-20,Fair',
      'Bob,Bob shop,2026-05-01,No',
      'Bob,Bob shop,2026-06-01,Fair',
    ],
    { columns: [name, company, date(2), answer(3)], listId, agreement: {} },
  );

  expect(result).toMatchObject({ takenDateCount: 1, updatedCount: 1 });
  expect((await readLeads(database, workspace, listId))?.slice(0, 2)).toEqual([
    { Name: 'Ada', Company: 'Ada shop' },
    {
      ...{ Name: 'Bob', Company: 'Bob shop' },
      ...{ 'Agreed to ads on': '2026-06-01', 'How they agreed to ads': 'Fair' },
    },
  ]);
});

test('a file without dates takes the dates of a list away too, unless the column is unticked', async () => {
  const workspace = await openWorkspace();
  const lines = [
    'Name,Company,Email status',
    'Ada,Ada shop,Unsubscribed',
    'Bob,Bob shop,Subscribed',
    'Cleo,Cleo shop,Pending',
  ];
  const columns = [name, company];
  const listId = await openDatedList(workspace);

  const kept = await importFile(workspace, lines, { columns, listId, agreement: { ignored: [2] } });
  expect(kept).toMatchObject({ takenDateCount: 0 });
  expect(await readDated(workspace, listId)).toEqual(people);

  const result = await importFile(workspace, lines, { columns, listId });
  expect(result).toMatchObject({
    ...{ takenDateCount: 1, refusedCount: 0, keptDateCount: 1 },
    rejections: [
      { reason: 'Said no or withdrew, date taken away' },
      { reason: 'Already in this list' },
      { reason: 'No clear yes in the file, still has a date' },
    ],
  });
  expect(await readDated(workspace, listId)).toEqual(people.filter((person) => person !== 'Ada'));

  const emails = await importFile(workspace, [...lines, 'Bob,Bob shop,Unsubscribed'], {
    ...{ columns, listId, agreement: { purpose: 'emails' } },
  });
  expect(emails).toMatchObject({ takenDateCount: 0 });
});

const email: ImportColumn = { index: 2, target: { kind: 'field', field: 'work_email' } };

async function openListWithEmails(workspace: TestWorkspace) {
  const lines = people.slice(0, 3).map((person) => `${person},${person} shop,${person}@x.example`);
  const dated = lines.map((line) => `${line},2026-04-03`);
  const { listId } = await importFile(
    workspace,
    ['Name,Company,Email,Agreed to ads on', ...dated],
    {
      columns: [name, company, email, date(3)],
      agreement: { how: 'Form' },
    },
  );
  return listId;
}

test('a row without a name or a company takes the date of its email away', async () => {
  const workspace = await openWorkspace();
  const listId = await openListWithEmails(workspace);

  const result = await importFile(
    workspace,
    [
      'Name,Company,Email,Email status',
      ',,ada@x.example,Unsubscribed',
      'Bob,,bob@x.example,Unsubscribed',
      ',,dan@x.example,Unsubscribed',
      'Cleo,Cleo shop,Unsubscribed',
    ],
    { columns: [name, company, email], listId },
  );

  const taken = 'Said no or withdrew, date taken away';
  expect(result).toMatchObject({
    ...{ importedCount: 0, takenDateCount: 2, keptDateCount: 0 },
    rejections: [
      ...[{ reason: taken }, { reason: taken }, { reason: 'No name' }],
      {
        reason:
          'It has 3 values, but the header has 4. If they said no or withdrew, their date stays.',
      },
    ],
  });
  expect(await readDated(workspace, listId)).toEqual(['Cleo']);
  expect(await readLeads(database, workspace, listId)).toHaveLength(3);
});

test('a day that can be read in two ways takes the date away when one of them is later', async () => {
  const workspace = await openWorkspace();
  const listId = await openDatedList(workspace);

  const result = await importFile(
    workspace,
    [
      'Name,Company,Consent withdrawn on',
      'Ada,Ada shop,01/06/2026',
      'Bob,Bob shop,02/03/2026',
      'Cleo,Cleo shop,Consent was withdrawn',
    ],
    { columns: [name, company], listId },
  );

  expect(result).toMatchObject({ takenDateCount: 1, keptDateCount: 2 });
  expect(await readDated(workspace, listId)).toEqual(people.filter((person) => person !== 'Ada'));
});

test('the status of an order or a payment takes no date away', async () => {
  const workspace = await openWorkspace();
  const listId = await openDatedList(workspace);

  for (const [header, status] of [
    ['Payment status', 'Declined'],
    ['Order status', 'Rejected'],
    ['حالة الطلب', 'ملغي'],
  ] as const) {
    const lines = [`Name,Company,${header}`, `Ada,Ada shop,${status}`];
    const result = await importFile(workspace, lines, { columns: [name, company], listId });
    expect(result).toMatchObject({ takenDateCount: 0, keptDateCount: 1 });
  }
  for (const [header, no, declined] of [
    ['Paid', 'No', 'Declined'],
    ['Delivered', '0', 'Refused'],
    ['تم الدفع', 'لا', 'مرفوض'],
  ] as const) {
    const lines = [`Ada,Ada shop,${no}`, `Bob,Bob shop,${declined}`, 'Cleo,Cleo shop,Yes'];
    const file = [`Name,Company,${header}`, ...lines];
    const result = await importFile(workspace, file, { columns: [name, company], listId });
    expect(result).toMatchObject({ takenDateCount: 0, keptDateCount: 2 });
  }
  expect(await readDated(workspace, listId)).toEqual(people);
});

test('an older export cannot bring back the agreement that a newer file ended', async () => {
  const workspace = await openWorkspace();
  const listId = await openDatedList(workspace);
  const take = async (...lines: string[]) => {
    const header = 'Name,Company,Ads consent date,Ads consent,Consent withdrawn on';
    return importFile(workspace, [header, ...lines], {
      ...{ columns: [name, company, date(2)], listId, agreement: { how } },
    });
  };

  const ended = await take(
    ...['Ada,Ada shop,2026-05-01,Unsubscribed,', 'Bob,Bob shop,,,2026-06-01'],
    'Gus,Gus shop,,,2026-06-01',
  );
  expect(ended).toMatchObject({ takenDateCount: 2, importedCount: 1 });
  const older = await take(
    ...['Ada,Ada shop,2026-05-01,Subscribed,', 'Bob,Bob shop,2026-05-15,Subscribed,'],
    'Gus,Gus shop,2026-05-15,Subscribed,',
  );

  expect(older).toMatchObject({ updatedCount: 0, takenDateCount: 0 });
  expect(await readDated(workspace, listId)).toEqual(['Cleo', 'Dan', 'Eve', 'Fay']);
});
