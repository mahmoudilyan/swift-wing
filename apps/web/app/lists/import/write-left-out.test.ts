import { expect, test } from 'vitest';
import { describeAttachment, writeLeftOut } from './write-left-out.ts';

test('writes the rows as they were, quoted only where a reader needs it', () => {
  const text = writeLeftOut({
    columns: ['Name', 'Note', 'Why it was left out'],
    rows: [
      ['Ada', '=1+1', 'No name'],
      ['Bob "B" Birch', 'one, two', ' '],
      ['Cleo', 'two\nlines', ''],
    ],
  });

  expect(text).toBe(
    '\uFEFFName,Note,Why it was left out\r\n' +
      'Ada,=1+1,No name\r\n' +
      '"Bob ""B"" Birch","one, two"," "\r\n' +
      'Cleo,"two\nlines",\r\n',
  );
});

test('names the download in every browser, and keeps the header in one line', () => {
  expect(describeAttachment('Köln "Süd"\r\n(1).csv')).toBe(
    'attachment; filename="Koln Sud(1).csv"; ' +
      "filename*=UTF-8''K%C3%B6ln%20%22S%C3%BCd%22%0D%0A%281%29.csv",
  );
});
