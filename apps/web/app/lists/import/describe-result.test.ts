import type { ImportResult } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { describeResult } from './describe-result.ts';

const result: ImportResult = {
  listId: '0193b4c0-0000-7000-8000-000000000001',
  listName: 'Partner referrals',
  fileName: 'partner-referrals.csv',
  importedCount: 314,
  rejectedCount: 4,
  datedCount: 0,
  unreadDateCount: 0,
  unansweredCount: 0,
  refusedCount: 0,
  keptDateCount: 0,
  takenDateCount: 0,
  updatedCount: 0,
  canDownload: true,
  rejections: Array.from({ length: 4 }, (_row, index) => ({
    lineNumber: index + 2,
    summary: 'Ada',
    reason: 'No name',
  })),
};

test('counts imported and left-out rows', () => {
  expect(describeResult(result)).toEqual({
    title: '314 leads imported',
    note: '4 of the 318 rows in partner-referrals.csv were left out.',
    agreement: undefined,
    rest: undefined,
    download: 'Download the 4 rows',
  });
});

test('says when every row was imported, or none', () => {
  const whole = { ...result, importedCount: 1, rejectedCount: 0, rejections: [] };
  const none = {
    ...result,
    importedCount: 0,
    rejectedCount: 1,
    rejections: result.rejections.slice(1, 2),
  };

  expect(describeResult(whole)).toEqual({
    title: '1 lead imported',
    note: 'Every row in partner-referrals.csv was imported.',
    agreement: undefined,
    rest: undefined,
    download: undefined,
  });
  expect(describeResult(none)).toMatchObject({
    title: 'No leads imported',
    note: '1 of the 1 row in partner-referrals.csv was left out.',
    download: 'Download the row',
  });
});

test('points to the download for the rows it does not show, until they are forgotten', () => {
  const long = { ...result, rejectedCount: 1204 };

  expect(describeResult(long).rest).toBe('The first 4 are shown. The download has all 1,204.');
  expect(describeResult({ ...long, canDownload: false })).toMatchObject({
    note: '1,204 of the 1,518 rows in partner-referrals.csv were left out. They can no longer be downloaded.',
    rest: 'The first 4 are shown.',
    download: undefined,
  });
});

test.each([
  [
    [40, 3, 12],
    '40 leads have a date when they agreed. 3 dates could not be read. 12 people were already in the list and got their date.',
  ],
  [
    [1, 1, 1],
    '1 lead has a date when they agreed. 1 date could not be read. 1 person was already in the list and got their date.',
  ],
  [[1204, 0, 0], '1,204 leads have a date when they agreed.'],
  [[0, 2, 0], '2 dates could not be read.'],
  [[0, 0, 1], '1 person was already in the list and got their date.'],
  [[0, 0, 0], undefined],
])('says who has a date: %j', ([datedCount = 0, unreadDateCount = 0, updatedCount = 0], words) => {
  const counts = { datedCount, unreadDateCount, updatedCount };

  expect(describeResult({ ...result, ...counts }).agreement).toBe(words);
});

test.each([
  [[1, 0], '1 lead got no date, because the file does not say how they agreed.'],
  [[2, 0], '2 leads got no date, because the file does not say how they agreed.'],
  [[0, 0], undefined],
  [[0, 1], '1 lead got no date, because the file does not clearly say yes.'],
  [
    [1204, 2],
    '1,204 leads got no date, because the file does not say how they agreed. 2 leads got no date, because the file does not clearly say yes.',
  ],
])('says why a date was not used: %j', ([unansweredCount = 0, refusedCount = 0], words) => {
  expect(describeResult({ ...result, unansweredCount, refusedCount }).agreement).toBe(words);
});

test.each([
  [
    [0, 1],
    'For 1 person the file does not clearly say yes, but they still have a date in this list. Delete it there, or put them on do not contact.',
  ],
  [
    [0, 1204],
    'For 1,204 people the file does not clearly say yes, but they still have a date in this list. Delete it there, or put them on do not contact.',
  ],
  [
    [2, 1],
    '2 leads got no date, because the file does not clearly say yes. For 1 person the file does not clearly say yes, but they still have a date in this list. Delete it there, or put them on do not contact.',
  ],
])(
  'says who keeps a date without a clear yes: %j',
  ([refusedCount = 0, keptDateCount = 0], words) => {
    expect(describeResult({ ...result, refusedCount, keptDateCount }).agreement).toBe(words);
  },
);

test.each([
  [0, undefined],
  [
    1,
    '1 person in this list said no or withdrew, so we took their date away. To stop ads for them everywhere, put them on do not contact.',
  ],
  [
    2,
    '2 people in this list said no or withdrew, so we took their date away. To stop ads for them everywhere, put them on do not contact.',
  ],
  [
    1204,
    '1,204 people in this list said no or withdrew, so we took their date away. To stop ads for them everywhere, put them on do not contact.',
  ],
])('says whose date the import took away: %j', (takenDateCount, words) => {
  expect(describeResult({ ...result, takenDateCount }).agreement).toBe(words);
});

test('an import that only takes dates away says so first', () => {
  const taken = { ...result, importedCount: 0, rejectedCount: 1, takenDateCount: 1 };

  expect(describeResult(taken)).toMatchObject({ title: '1 person lost their date' });
  expect(describeResult({ ...taken, takenDateCount: 2, rejectedCount: 2 })).toMatchObject({
    title: '2 people lost their date',
  });
  expect(describeResult({ ...taken, updatedCount: 1 }).title).toBe('1 person got their date');
});

test('an import that only brings dates says so, and leaves nobody out', () => {
  const dates = { ...result, importedCount: 0, rejectedCount: 0, rejections: [], updatedCount: 2 };

  expect(describeResult(dates)).toEqual({
    title: '2 people got their date',
    note: 'Every row in partner-referrals.csv was used.',
    agreement: '2 people were already in the list and got their date.',
    rest: undefined,
    download: undefined,
  });
  expect(describeResult({ ...dates, updatedCount: 1 }).title).toBe('1 person got their date');
  expect(describeResult({ ...dates, rejectedCount: 1, importedCount: 3 })).toMatchObject({
    title: '3 leads imported',
    note: '1 of the 6 rows in partner-referrals.csv was left out.',
  });
});
