import type { ImportResult } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { describeResult } from './describe-result.ts';

const result: ImportResult = {
  listId: '0193b4c0-0000-7000-8000-000000000001',
  listName: 'Partner referrals',
  fileName: 'partner-referrals.csv',
  importedCount: 314,
  rejectedCount: 4,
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
