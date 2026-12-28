import { randomUUID } from 'node:crypto';
import type { LeadField } from '@swift-wing/shared';
import type { Database } from '../src/create-database.ts';
import { importLeads } from '../src/index.ts';
import type { ImportRow, ImportTarget, LeadImport } from '../src/index.ts';

export function toField(field: LeadField): ImportTarget {
  return { kind: 'field', field };
}

export function toRows(cells: readonly (readonly string[])[]): ImportRow[] {
  return cells.map((row, index) => ({
    lineNumber: index + 2,
    cells: row,
    original: row,
    summary: row.join(', '),
  }));
}

export const nameAndCompany = [toField('name'), toField('company')];

export function describeImport({
  workspaceId,
  name = 'Leads',
  ...request
}: Partial<LeadImport> & { workspaceId: string; name?: string }): LeadImport {
  return {
    workspaceId,
    requestId: randomUUID(),
    destination: { name },
    fileName: 'leads.csv',
    fileColumns: ['Name', 'Company'],
    targets: nameAndCompany,
    rows: toRows([
      ['Judith Whitlock', 'Alder & Rowe'],
      ['Sanaa Rahimi', 'Birch'],
    ]),
    rejections: [],
    ...request,
  };
}

export async function importTestFile(
  database: Database,
  request: Parameters<typeof describeImport>[0],
) {
  const result = await importLeads(database, describeImport(request));
  if (result.status !== 'imported') {
    throw new Error(`The import was refused: ${result.status}`);
  }
  return result;
}
