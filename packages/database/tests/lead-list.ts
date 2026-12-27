import { randomUUID } from 'node:crypto';
import type { LeadField } from '@swift-wing/shared';
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { Database } from '../src/create-database.ts';
import { createSheet, ensureWorkspace } from '../src/index.ts';
import { sheetColumns, sheetRows } from '../src/schema/index.ts';
import { takeFirst } from './take-first.ts';

export type TestLead = Partial<Record<LeadField, string>>;

export function createWorkspace(database: Database, monthlyAllowanceMicros: number | null = null) {
  return ensureWorkspace(database, {
    clerkOrganizationId: `org_${randomUUID()}`,
    monthlyAllowanceMicros,
  });
}

function toValues(lead: TestLead, fields: readonly LeadField[]) {
  return Object.fromEntries(
    fields.flatMap((field, index) => {
      const value = lead[field];
      return value === undefined ? [] : [[String(index + 1), value]];
    }),
  );
}

export async function createLeadList(
  database: Database,
  {
    workspaceId,
    name = 'Leads',
    fields = ['name', 'company', 'job_title', 'linkedin_url', 'work_email'],
    leads,
  }: {
    workspaceId: string;
    name?: string;
    fields?: readonly LeadField[];
    leads: readonly TestLead[];
  },
) {
  const sheetId = await createSheet(database, {
    workspaceId,
    name,
    nextColumnKey: fields.length + 1,
  });
  if (fields.length > 0) {
    await database.insert(sheetColumns).values(
      fields.map((field, index) => ({
        sheetId,
        field,
        key: index + 1,
        kind: 'text' as const,
        name: field,
        position: index + 1,
      })),
    );
  }
  const rowIds =
    leads.length === 0
      ? []
      : await database
          .insert(sheetRows)
          .values(
            leads.map((lead, index) => ({
              sheetId,
              position: index + 1,
              values: toValues(lead, fields),
            })),
          )
          .returning({ id: sheetRows.id });
  return {
    workspaceId,
    sheetId,
    rowIds: rowIds.map(({ id }) => id),
    async edit(index: number, lead: TestLead) {
      const rowId = takeFirst(rowIds.slice(index)).id;
      await database
        .update(sheetRows)
        .set({ values: toValues(lead, fields) })
        .where(eq(sheetRows.id, rowId));
    },
    async remove(index: number) {
      const rowId = takeFirst(rowIds.slice(index)).id;
      await database
        .update(sheetRows)
        .set({ deletedAt: new Date() })
        .where(eq(sheetRows.id, rowId));
    },
  };
}

export async function listRowsByField(database: Database, sheetId: string) {
  const [columns, rows] = await Promise.all([
    database.select().from(sheetColumns).where(eq(sheetColumns.sheetId, sheetId)),
    database
      .select()
      .from(sheetRows)
      .where(and(eq(sheetRows.sheetId, sheetId), isNull(sheetRows.deletedAt)))
      .orderBy(asc(sheetRows.position), asc(sheetRows.id)),
  ]);
  return rows.map(({ values }) =>
    Object.fromEntries(
      columns.flatMap(({ key, name, field }) => {
        const value = values[key];
        return value === undefined ? [] : [[field ?? name, value]];
      }),
    ),
  );
}
