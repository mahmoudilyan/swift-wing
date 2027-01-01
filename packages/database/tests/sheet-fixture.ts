import { randomUUID } from 'node:crypto';
import { asc, eq, sql } from 'drizzle-orm';
import type { Database } from '../src/create-database.ts';
import { createSheet, ensureWorkspace } from '../src/index.ts';
import {
  sheetColumns,
  sheetRows,
  waterfallInputs,
  waterfallSteps,
  waterfallVersions,
} from '../src/schema/index.ts';

type SheetFixture = {
  workspaceId: string;
  sheetId: string;
  emailColumnId: string;
  domainColumnId: string;
  versionId: string;
  rowIds: string[];
};

type SheetFixtureOptions = {
  rowCount?: number;
  workspaceId?: string;
  monthlyAllowanceMicros?: number;
};

async function createColumns(database: Database, sheetId: string) {
  const [email, domain] = await database
    .insert(sheetColumns)
    .values([
      { sheetId, key: 1, kind: 'waterfall', name: 'Work email', position: 1, field: 'work_email' },
      { sheetId, key: 2, kind: 'text', name: 'Domain', position: 2, field: 'company_domain' },
    ])
    .returning({ id: sheetColumns.id });
  if (email === undefined || domain === undefined) {
    throw new Error('The columns were not created');
  }
  return { emailColumnId: email.id, domainColumnId: domain.id };
}

async function createRows(database: Database, sheetId: string, rowCount: number) {
  await database.insert(sheetRows).select(
    database
      .select({
        id: sql`uuidv7()`.as('id'),
        sheetId: sql`${sheetId}::uuid`.as('sheet_id'),
        leadId: sql`uuidv7()`.as('lead_id'),
        position: sql`series.position`.as('position'),
        values: sql`jsonb_build_object('2', 'example-' || series.position || '.com')`.as('values'),
        origins: sql`'{}'::jsonb`.as('origins'),
        hasFoundContacts: sql`false`.as('has_found_contacts'),
        deletedAgreementOn: sql`null::date`.as('deleted_agreement_on'),
        phoneTypedAt: sql`null::timestamptz`.as('phone_typed_at'),
        createdAt: sql`now()`.as('created_at'),
        updatedAt: sql`now()`.as('updated_at'),
        deletedAt: sql`null::timestamptz`.as('deleted_at'),
      })
      .from(sql`generate_series(1, ${rowCount}::integer) as series(position)`),
  );
  const rows = await database
    .select({ id: sheetRows.id })
    .from(sheetRows)
    .where(eq(sheetRows.sheetId, sheetId))
    .orderBy(asc(sheetRows.position));
  return rows.map(({ id }) => id);
}

async function createWaterfall(
  database: Database,
  {
    sheetId,
    emailColumnId,
    domainColumnId,
  }: Pick<SheetFixture, 'sheetId' | 'emailColumnId' | 'domainColumnId'>,
) {
  const [version] = await database
    .insert(waterfallVersions)
    .values({ sheetId, columnId: emailColumnId, number: 1, output: 'work_email' })
    .returning({ id: waterfallVersions.id });
  if (version === undefined) {
    throw new Error('The waterfall was not created');
  }
  await database
    .insert(waterfallInputs)
    .values({ sheetId, versionId: version.id, name: 'domain', columnId: domainColumnId });
  await database.insert(waterfallSteps).values({
    versionId: version.id,
    position: 1,
    endpointId: 'finder',
    priceMicros: 7000,
    chargeBasis: 'lookup',
  });
  return version.id;
}

export async function createSheetFixture(
  database: Database,
  { rowCount = 5, workspaceId, monthlyAllowanceMicros }: SheetFixtureOptions = {},
): Promise<SheetFixture> {
  const ownerId =
    workspaceId ??
    (await ensureWorkspace(database, {
      clerkOrganizationId: `org_${randomUUID()}`,
      monthlyAllowanceMicros: monthlyAllowanceMicros ?? null,
    }));
  const sheetId = await createSheet(database, {
    workspaceId: ownerId,
    name: 'Leads',
    nextColumnKey: 3,
  });
  const columns = await createColumns(database, sheetId);
  const rowIds = await createRows(database, sheetId, rowCount);
  const versionId = await createWaterfall(database, { sheetId, ...columns });
  return { workspaceId: ownerId, sheetId, ...columns, versionId, rowIds };
}
