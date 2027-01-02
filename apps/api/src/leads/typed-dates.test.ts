import { listLiveColumns } from '@swift-wing/database';
import { deletedColumnSchema, editedLeadSchema, leadPageSchema } from '@swift-wing/shared';
import type { LeadField } from '@swift-wing/shared';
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

const { database, openWorkspace } = await openListApi();
const file = [
  'Name,Company,Agreed to ads on,How they agreed to ads',
  `Ada,Acme,2026-04-03,"${how}"`,
  `Bob,Birch,2026-05-06,"${how}"`,
];
const columns = [name, company, date(2), answer(3)];
const ada = { Name: 'Ada', Company: 'Acme' };
const bob = { Name: 'Bob', Company: 'Birch' };
const agreed = (day: string) => ({ 'Agreed to ads on': day, 'How they agreed to ads': how });

async function openDatedList() {
  const workspace = await openWorkspace();
  const { listId } = await importFile(workspace, file, { columns });
  const { leads } = await workspace.read(leadPageSchema, 'GET', `/lists/${listId}/rows`);
  const rowIds = leads.map(({ id }) => id);
  const findColumn = async (field: LeadField) =>
    (await listLiveColumns(database, listId)).find((column) => column.field === field)?.id ?? '';
  return {
    rowIds,
    type: async (at: number, value: string | null, field: LeadField = 'agreed_to_ads_on') => {
      const path = `/lists/${listId}/rows/${rowIds[at] ?? ''}/cells/${await findColumn(field)}`;
      return workspace.send('PATCH', path, { value });
    },
    deleteRows: () =>
      workspace.send('POST', `/lists/${listId}/rows/delete`, {
        selection: { kind: 'rows', rowIds },
      }),
    deleteDates: async () =>
      workspace.read(
        deletedColumnSchema,
        'DELETE',
        `/lists/${listId}/columns/${await findColumn('agreed_to_ads_on')}`,
      ),
    importAgain: (lines = file) => importFile(workspace, lines, { columns, listId }),
    read: () => readLeads(database, workspace, listId),
  };
}

test('a typed day is stored in one form, and any other text is refused with an example', async () => {
  const list = await openDatedList();

  const typed = await list.type(0, '13/04/2026');

  expect(typed.status).toBe(200);
  expect(editedLeadSchema.parse(typed.body)).toMatchObject({
    ...{ isDateDeleted: false, lead: { values: { 3: '2026-04-13' } } },
  });
  for (const value of ['03/04/2026', 'yes', '2099-01-01', '31/02/2026']) {
    expect(await list.type(0, value)).toEqual({
      status: 400,
      body: {
        error: 'Enter a day that is not in the future, like 2026-04-03.',
        code: 'not_a_date',
      },
    });
  }
  expect((await list.type(0, '03/04/2026', 'ads_agreement')).status).toBe(200);
  expect((await list.read())?.[0]).toMatchObject({ 'Agreed to ads on': '2026-04-13' });
});

test.each(['', null, '  '])(
  'a date that somebody deletes with %j stays away when the same file comes again',
  async (nothing) => {
    const list = await openDatedList();

    const deleted = await list.type(0, nothing);

    expect(editedLeadSchema.parse(deleted.body).isDateDeleted).toBe(true);
    expect(await list.importAgain()).toMatchObject({ importedCount: 0, updatedCount: 0 });
    const without = { ...ada, 'How they agreed to ads': how };
    expect(await list.read()).toEqual([without, { ...bob, ...agreed('2026-05-06') }]);

    await list.deleteRows();
    expect(await list.importAgain()).toMatchObject({ importedCount: 2, datedCount: 1 });
    expect(await list.read()).toEqual([ada, { ...bob, ...agreed('2026-05-06') }]);

    await list.importAgain(file.map((line) => line.replace('2026-04-03', '2026-09-01')));
    expect(await list.read()).toEqual([
      { ...ada, ...agreed('2026-09-01') },
      { ...bob, ...agreed('2026-05-06') },
    ]);
  },
);

test('a deleted column says how many dates are gone, and the same file brings none back', async () => {
  const list = await openDatedList();

  expect(await list.deleteDates()).toEqual({ deletedDateCount: 2 });

  expect(await list.importAgain()).toMatchObject({ importedCount: 0, updatedCount: 0 });
  await list.deleteRows();
  expect(await list.importAgain()).toMatchObject({ importedCount: 2, datedCount: 0 });
  expect(await list.read()).toEqual([ada, bob]);
});
