import { createLeadKeyIndex, isBlank, leadKeys, readMailbox } from '@swift-wing/shared';
import type { LeadField, LeadKey, Withdrawal } from '@swift-wing/shared';

export type ImportRow = {
  lineNumber: number;
  cells: readonly string[];
  summary: string;
  original: readonly string[];
  dateProblem?: 'refused' | 'unanswered' | 'unread' | undefined;
  withdrawal?: Withdrawal | undefined;
};

export type ImportRejection = Omit<ImportRow, 'cells' | 'dateProblem' | 'withdrawal'> & {
  reason: string;
  row?: ImportRow;
};
export type ClearNo = { line: ImportRow; on: string | null };
export type FileLines = { lines: ImportRow[]; noes: ImportRow[] };
export type PersonLines = FileLines & { row: ImportRow; keys: readonly LeadKey[] };
type Keyed = FileLines & { keys: readonly LeadKey[] };
type Group = { keys: Map<string, LeadKey>; no: ClearNo | undefined; people: Keyed[] };
type ReadKeys = (row: ImportRow) => readonly LeadKey[];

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

export function rejectRow(
  { lineNumber, summary, original }: ImportRow,
  reason: string,
): ImportRejection {
  return { lineNumber, summary, original, reason };
}

export function readClearNo(line: ImportRow): ClearNo | undefined {
  return line.withdrawal === undefined ? undefined : { line, on: line.withdrawal.on };
}

function chooseLastNo(one: ClearNo | undefined, other: ClearNo | undefined) {
  if (one === undefined || other === undefined) {
    return one ?? other;
  }
  return one.on !== null && (other.on === null || other.on > one.on) ? other : one;
}

export function readPersonKeys(keys: readonly LeadKey[]) {
  return keys.map(({ key, kind }) => ({ kind, key: kind === 'email' ? readMailbox(key) : key }));
}

function makeGroup(keys: readonly LeadKey[], no: ClearNo | undefined, person?: Keyed): Group {
  const own = readPersonKeys(keys).map((key) => [`${key.kind} ${key.key}`, key] as const);
  return { keys: new Map(own), no, people: person === undefined ? [] : [person] };
}

function joinGroups(into: Group, { keys, no, people }: Group) {
  for (const [text, key] of keys) {
    into.keys.set(text, key);
  }
  for (const person of people) {
    into.people.push(person);
  }
  into.no = chooseLastNo(into.no, no);
}

function groupByStrongKeys(parts: readonly Group[]) {
  const index = createLeadKeyIndex<Group>();
  const groups = new Set<Group>();
  for (const part of parts) {
    const [largest, ...others] = index
      .findByStrongKey([...part.keys.values()])
      .toSorted((left, right) => right.keys.size - left.keys.size);
    const group = largest ?? part;
    groups.add(group);
    index.add(group, [...part.keys.values()]);
    if (group !== part) {
      joinGroups(group, part);
    }
    for (const other of others) {
      index.merge(other, group);
      joinGroups(group, other);
      groups.delete(other);
    }
  }
  return [...groups];
}

export function findLastNo(noes: readonly (ClearNo | undefined)[]) {
  return noes.reduce<ClearNo | undefined>((last, no) => chooseLastNo(last, no), undefined);
}

function shareNoes(rows: readonly ImportRow[], people: readonly Keyed[], readKeys: ReadKeys) {
  const noes = rows.flatMap((row) => readClearNo(row) ?? []);
  if (noes.length === 0) {
    return;
  }
  const byName = createLeadKeyIndex<ClearNo>();
  for (const no of noes) {
    byName.add(no, readKeys(no.line));
  }
  const groups = groupByStrongKeys([
    ...people.map((person) => {
      const { keys, lines } = person;
      const no = findLastNo([...lines.map(readClearNo), ...byName.findByWeakKey(keys)]);
      return makeGroup([...keys, ...lines.flatMap(readKeys)], no, person);
    }),
    ...rows.map((row) => makeGroup(readKeys(row), readClearNo(row))),
  ]);
  const reached = createLeadKeyIndex<Group>();
  for (const group of groups.filter(({ no }) => no !== undefined)) {
    reached.add(group, [...group.keys.values()]);
  }
  for (const group of groups.filter((one) => one.people.length > 0)) {
    const namesakes = reached.findByWeakKey([...group.keys.values()]);
    const last = findLastNo([group.no, ...namesakes.map(({ no }) => no)]);
    for (const person of group.people) {
      if (last !== undefined && !person.lines.includes(last.line)) {
        person.noes.push(last.line);
      }
    }
  }
}

export function chooseImportRows<Lead extends { keys: readonly LeadKey[] }>(
  { rejections, rows }: { rejections: readonly ImportRejection[]; rows: readonly ImportRow[] },
  { fields, knownLeads }: { fields: readonly (LeadField | null)[]; knownLeads: readonly Lead[] },
) {
  const known = knownLeads.map((lead): Keyed & { lead: Lead } => ({
    ...{ lead, keys: lead.keys, lines: [], noes: [] },
  }));
  const inList = createLeadKeyIndex<Keyed>();
  for (const person of known) {
    inList.add(person, person.keys);
  }
  const inFile = createLeadKeyIndex<Keyed>();
  const accepted: PersonLines[] = [];
  const keysOfRow = new Map<ImportRow, readonly LeadKey[]>();
  const readKeys: ReadKeys = (row) => keysOfRow.get(row) ?? readRowKeys(row, fields);

  for (const row of rows) {
    const keys = readKeys(row);
    keysOfRow.set(row, keys);
    const [inListForSure] = inList.findByStrongKey(keys);
    const found = inListForSure ?? inFile.find(keys) ?? inList.find(keys);
    if (found === undefined) {
      const person = { row, keys, lines: [row], noes: [] };
      inFile.add(person, keys);
      accepted.push(person);
    } else {
      found.lines.push(row);
    }
  }
  const leftOut = rejections.flatMap(({ row }) => row ?? []);
  shareNoes([...rows, ...leftOut], [...accepted, ...known], readKeys);
  return {
    accepted,
    known: known.filter(({ lines, noes }) => lines.length + noes.length > 0),
  };
}
