import { describe, expect, test } from 'vitest';
import { readCsv, UnreadableFileError } from './read-csv.ts';

function read(content: string) {
  return readCsv(Buffer.from(content));
}

function accepted(lineNumber: number, ...values: string[]) {
  return { lineNumber, values, reason: null };
}

describe('rows', () => {
  test('keeps rows that match the header', async () => {
    expect(await read('Name,Company\nJudith,Alder\nSanaa,\n')).toEqual({
      columns: ['Name', 'Company'],
      rows: [accepted(2, 'Judith', 'Alder'), accepted(3, 'Sanaa', '')],
    });
  });

  test('rejects only rows with a different number of values', async () => {
    const { rows } = await read('a,b\n1\n1,2\n1,2,3\n,\n');

    expect(rows).toEqual([
      { lineNumber: 2, values: ['1'], reason: 'It has 1 value, but the header has 2.' },
      accepted(3, '1', '2'),
      { lineNumber: 4, values: ['1', '2', '3'], reason: 'It has 3 values, but the header has 2.' },
      accepted(5, '', ''),
    ]);
  });

  test('ignores blank lines but counts them in row numbers', async () => {
    expect(await read('\n\na,b\n\n1,2\n   \n\t\n3,4\n\n')).toEqual({
      columns: ['a', 'b'],
      rows: [accepted(5, '1', '2'), accepted(8, '3', '4')],
    });
  });

  test('keeps a quoted empty value in a one-column file', async () => {
    const { rows } = await read('a\n""\n\nx\n');

    expect(rows).toEqual([accepted(2, ''), accepted(4, 'x')]);
  });

  test('keeps values as written', async () => {
    const { rows } = await read('a,b\n" 1 ","say ""hi"", ok"\n5" pipe,"x"y\n');

    expect(rows).toEqual([accepted(2, ' 1 ', 'say "hi", ok'), accepted(3, '5" pipe', '"x"y')]);
  });
});

describe('line endings', () => {
  test.each([
    ['Unix', '\n'],
    ['Windows', '\r\n'],
    ['old Mac', '\r'],
  ])('numbers rows by their first line with %s line endings', async (_name, ending) => {
    const { rows } = await read(['a,b', '"x', '', 'y",2', '', '3,4', '5'].join(ending));

    expect(rows).toEqual([
      accepted(2, 'x\n\ny', '2'),
      accepted(6, '3', '4'),
      { lineNumber: 7, values: ['5'], reason: 'It has 1 value, but the header has 2.' },
    ]);
  });

  test('reads a file that mixes line endings', async () => {
    const { rows } = await read('a,b\r\n1,2\n3,4\r5,6');

    expect(rows).toEqual([accepted(2, '1', '2'), accepted(3, '3', '4'), accepted(4, '5', '6')]);
  });
});

describe('header', () => {
  test('ignores a byte order mark', async () => {
    expect((await read('\uFEFF"Name",Company\nJudith,Alder')).columns).toEqual(['Name', 'Company']);
  });

  test.each([
    [
      'semicolons',
      'Name;"Last, first";Company\nJudith;x;Alder',
      ['Name', 'Last, first', 'Company'],
    ],
    [
      'tabs',
      'Name\tCompany, legal\tCity\nJudith\tAlder\tBoston',
      ['Name', 'Company, legal', 'City'],
    ],
    ['commas on a tie', 'Name;Title,Company\nJudith,Alder', ['Name;Title', 'Company']],
    [
      'commas after a line break in a name',
      '"First;\n;;name",Company\nJudith,Alder',
      ['First;\n;;name', 'Company'],
    ],
  ])('separates by %s', async (_name, content, columns) => {
    expect((await read(content)).columns).toEqual(columns);
  });

  test('keeps the unnamed column of a trailing separator', async () => {
    expect((await read('a,b,\n1,2,\n')).columns).toEqual(['a', 'b', '']);
  });
});

describe('refused files', () => {
  test.each([
    ['is empty', Buffer.from(''), 'The file is empty.'],
    ['has only a byte order mark', Buffer.from('\uFEFF'), 'The file is empty.'],
    ['has only blank lines', Buffer.from('\n  \r\n\n'), 'The file is empty.'],
    [
      'has only a header',
      Buffer.from('Name,Company\n\n'),
      'The file has a header but no rows below it.',
    ],
    [
      'is not UTF-8',
      Buffer.from('Name\nJos\u00e9', 'latin1'),
      'The file is not saved as UTF-8 text. In Excel, choose "CSV UTF-8" when saving.',
    ],
    [
      'is UTF-16',
      Buffer.from('\uFEFFName\nJudith', 'utf16le'),
      'The file is not saved as UTF-8 text. In Excel, choose "CSV UTF-8" when saving.',
    ],
    ['contains null characters', Buffer.from('a\nx\0y'), 'The file is not a text file.'],
    [
      'never closes a quote',
      Buffer.from('a,b\n1,2\n"3,4\n5,6\n'),
      'A quotation mark opened after line 2 is never closed.',
    ],
    [
      'never closes a quote in the header',
      Buffer.from('"a,b\n1,2\n'),
      'A quotation mark opened on the first line with text is never closed.',
    ],
    [
      'has too many rows',
      Buffer.from(`a\n${'1\n'.repeat(50_001)}`),
      'The file has more than 50,000 rows. Split it into smaller files.',
    ],
  ])('refuses a file that %s', async (_name, content, message) => {
    await expect(readCsv(content)).rejects.toThrow(new UnreadableFileError(message));
  });

  test('accepts 50,000 rows', async () => {
    expect((await read(`a\n${'1\n'.repeat(50_000)}`)).rows).toHaveLength(50_000);
  });
});
