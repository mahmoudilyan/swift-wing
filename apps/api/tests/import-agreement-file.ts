import { randomUUID } from 'node:crypto';
import { listLeads, listLiveColumns } from '@swift-wing/database';
import type { Database } from '@swift-wing/database';
import { createdSchema, emptyLeadView, importResultSchema } from '@swift-wing/shared';
import type { AgreementPart, ImportColumn } from '@swift-wing/shared';
import { expect } from 'vitest';
import { createImportForm } from './open-list-api.ts';
import type { TestWorkspace } from './open-list-api.ts';

export const how = 'Tick box in our plugin, https://shop.example/terms';
export const name: ImportColumn = { index: 0, target: { kind: 'field', field: 'name' } };
export const company: ImportColumn = { index: 1, target: { kind: 'field', field: 'company' } };
export const date = (index: number): ImportColumn => ({
  index,
  target: { kind: 'field', field: 'agreed_to_ads_on' },
});
export const answer = (index: number): ImportColumn => ({
  index,
  target: { kind: 'field', field: 'ads_agreement' },
});
export const ordinary = (index: number, called: string): ImportColumn => ({
  index,
  target: { kind: 'new', name: called },
});

type Fields = {
  columns: readonly ImportColumn[];
  agreement?: Partial<AgreementPart> | undefined;
  listId?: string;
};

export function send(workspace: TestWorkspace, lines: readonly string[], fields: Fields) {
  const { agreement, columns, listId } = fields;
  const part = { purpose: 'ads', order: null, how: null, ignored: [], ...agreement };
  const form = createImportForm(lines.join('\n'), {
    ...{ requestId: randomUUID(), columns },
    ...(listId === undefined ? { name: 'Shops' } : { listId }),
    ...(agreement === undefined ? {} : { agreement: part }),
  });
  return workspace.send('POST', '/imports', form);
}

export async function importFile(
  workspace: TestWorkspace,
  lines: readonly string[],
  fields: Fields,
) {
  const answered = await send(workspace, lines, fields);
  expect(answered).toMatchObject({ status: 201 });
  const { id } = createdSchema.parse(answered.body);
  return workspace.read(importResultSchema, 'GET', `/imports/${id}`);
}

export async function readLeads(
  database: Database,
  { workspaceId }: TestWorkspace,
  listId: string,
) {
  const list = { workspaceId, sheetId: listId, view: emptyLeadView };
  const columns = await listLiveColumns(database, listId);
  const page = await listLeads(database, { ...list, offset: 0, limit: 100 });
  return page?.leads.map(({ values }) =>
    Object.fromEntries(
      columns.flatMap(({ key, name: called }) =>
        values[key] === undefined ? [] : [[called, values[key]]],
      ),
    ),
  );
}
