import { parse } from 'csv-parse/sync';
import { expect, test } from 'vitest';
import { describeAttachment, writeCsv } from './write-csv.ts';

async function* listBatches(values: readonly string[]) {
  yield await Promise.resolve(values.map((value) => ({ values: { '4': value } })));
}

async function write(...values: string[]) {
  const parts: string[] = [];
  for await (const part of writeCsv([{ key: 4, name: 'Value' }], listBatches(values))) {
    parts.push(part);
  }
  return parts.join('');
}

test.each([
  ['=1+1', "'=1+1"],
  ['@name', "'@name"],
  ['+1 404 555 0163', '+1 404 555 0163'],
  ['-12.5', '-12.5'],
  ['+cmd', "'+cmd"],
  ['-', "'-"],
  ['Compilers, Inc.', '"Compilers, Inc."'],
  ['say "hi"', '"say ""hi"""'],
  ['two\nlines', '"two\nlines"'],
  [' space', '" space"'],
  ['', ''],
])('writes %j safely', async (value, written) => {
  expect(await write(value)).toBe(`\uFEFFValue\r\n${written}\r\n`);
});

test('is read back with the same values', async () => {
  const values = ['a,b', 'say "hi"', 'two\r\nlines', '+1 404 555 0163', 'Zürich', ''];

  const rows: unknown = parse(await write(...values), { bom: true, skip_empty_lines: false });

  expect(rows).toEqual([['Value'], ...values.map((value) => [value])]);
});

test.each([
  ['Clinic owners, Zürich', false, 'clinic-owners-zurich.csv', 'clinic-owners-z%C3%BCrich.csv'],
  ['東京', true, '-sample-data.csv', '%E6%9D%B1%E4%BA%AC-sample-data.csv'],
  ['"\r\n', false, 'leads.csv', 'leads.csv'],
])('names the file of %j', (name, isSample, plain, encoded) => {
  expect(describeAttachment(name, { isSample })).toBe(
    `attachment; filename="${plain}"; filename*=UTF-8''${encoded}`,
  );
});
