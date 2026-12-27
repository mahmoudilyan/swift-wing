import { createLeadKeyIndex, isBlank, leadKeys } from '@swift-wing/shared';
import type { LeadField, LeadKey } from '@swift-wing/shared';

export type ImportRow = {
  lineNumber: number;
  cells: readonly string[];
  summary: string;
  original: readonly string[];
};

export type ImportRejection = Omit<ImportRow, 'cells'> & { reason: string };

function readRowKeys({ cells }: ImportRow, fields: readonly (LeadField | null)[]) {
  return leadKeys(
    Object.fromEntries(
      fields.flatMap((field, index) => {
        const value = cells[index] ?? '';
        return field === null || isBlank(value) ? [] : [[field, value]];
      }),
    ),
  );
}

export function chooseImportRows(
  rows: readonly ImportRow[],
  {
    fields,
    existingKeys,
  }: { fields: readonly (LeadField | null)[]; existingKeys: readonly (readonly LeadKey[])[] },
) {
  const inList = createLeadKeyIndex<number>();
  for (const [index, keys] of existingKeys.entries()) {
    inList.add(index, keys);
  }
  const inFile = createLeadKeyIndex<number>();
  const accepted: ImportRow[] = [];
  const repeated: ImportRejection[] = [];

  function findReason(keys: readonly LeadKey[]) {
    const sameLine = inFile.find(keys);
    if (sameLine !== undefined) {
      return `Same person as line ${String(sameLine)}`;
    }
    return inList.find(keys) === undefined ? undefined : 'Already in this list';
  }

  for (const row of rows) {
    const keys = readRowKeys(row, fields);
    const reason = findReason(keys);
    if (reason === undefined) {
      inFile.add(row.lineNumber, keys);
      accepted.push(row);
    } else {
      const { lineNumber, summary, original } = row;
      repeated.push({ lineNumber, summary, original, reason });
    }
  }
  return { accepted, repeated };
}
