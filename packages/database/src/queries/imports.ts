import { randomUUID } from 'node:crypto';
import { asc, desc, eq } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { importRejections, imports, sheetColumns, sheetRows } from '../schema/index.ts';
import { createSheet, findSheet } from './sheets.ts';
import type { SheetPageRequest } from './sheets.ts';

const batchSize = 5000;

export type SheetImport = {
  workspaceId: string;
  name: string;
  fileName: string;
  columns: string[];
  rows: string[][];
  rejections: { lineNumber: number; reason: string }[];
};

function* splitIntoBatches<Item>(items: readonly Item[]) {
  for (let start = 0; start < items.length; start += batchSize) {
    yield { start, items: items.slice(start, start + batchSize) };
  }
}

function toStoredValues(values: readonly string[]) {
  return Object.fromEntries(
    values.flatMap((value, index) => (value === '' ? [] : [[String(index + 1), value]])),
  );
}

export function importSheet(
  database: Database,
  { workspaceId, name, fileName, columns, rows, rejections }: SheetImport,
) {
  return database.transaction(async (transaction) => {
    const sheetId = await createSheet(transaction, {
      workspaceId,
      name,
      nextColumnKey: columns.length + 1,
    });
    for (const { start, items } of splitIntoBatches(columns)) {
      await transaction.insert(sheetColumns).values(
        items.map((columnName, index) => ({
          sheetId,
          key: start + index + 1,
          kind: 'text' as const,
          name: columnName,
          position: start + index + 1,
        })),
      );
    }
    for (const { start, items } of splitIntoBatches(rows)) {
      await transaction.insert(sheetRows).values(
        items.map((values, index) => ({
          sheetId,
          position: start + index + 1,
          values: toStoredValues(values),
        })),
      );
    }
    const [created] = await transaction
      .insert(imports)
      .values({
        sheetId,
        requestId: randomUUID(),
        fileName,
        columns,
        importedCount: rows.length,
        rejectedCount: rejections.length,
      })
      .returning({ id: imports.id });
    if (created === undefined) {
      throw new Error('The import was not recorded');
    }
    for (const { items } of splitIntoBatches(rejections)) {
      await transaction
        .insert(importRejections)
        .values(items.map((rejection) => ({ ...rejection, summary: '', importId: created.id })));
    }
    return sheetId;
  });
}

export async function findImportPage(database: Database, request: SheetPageRequest) {
  const sheet = await findSheet(database, request);
  if (sheet === undefined) {
    return undefined;
  }
  const [sheetImport] = await database
    .select()
    .from(imports)
    .where(eq(imports.sheetId, sheet.id))
    .orderBy(desc(imports.createdAt), desc(imports.id))
    .limit(1);
  if (sheetImport === undefined) {
    return undefined;
  }
  const rejections = await database
    .select({ lineNumber: importRejections.lineNumber, reason: importRejections.reason })
    .from(importRejections)
    .where(eq(importRejections.importId, sheetImport.id))
    .orderBy(asc(importRejections.lineNumber))
    .limit(request.pageSize)
    .offset((request.page - 1) * request.pageSize);
  return {
    sheetName: sheet.name,
    fileName: sheetImport.fileName,
    importedCount: sheetImport.importedCount,
    rejectedCount: sheetImport.rejectedCount,
    rejections,
  };
}
