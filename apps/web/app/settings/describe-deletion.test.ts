import { expect, test } from 'vitest';
import { describeDeletion } from './describe-deletion.ts';

const preview = {
  name: 'Kestrel Robotics',
  listCount: 4,
  workflowCount: 1,
  audienceCount: 0,
  restorableUntil: '2027-01-25',
  planName: null,
  planEndsOn: null,
  boughtLeft: 0,
};
const always =
  'Runs stop now and workflows are turned off. You can restore the workspace until 25 January. After that it is gone for good.';

test('says what goes and until when it can come back', () => {
  expect(describeDeletion(preview)).toEqual({
    title: 'Delete Kestrel Robotics?',
    note: '4 lists, 1 workflow and 0 audiences go with it.',
    warnings: [always],
  });
});

test('warns about the plan, bought credits and people already sent', () => {
  expect(
    describeDeletion({
      ...preview,
      audienceCount: 2,
      planName: 'Middle',
      planEndsOn: '2026-12-31',
      boughtLeft: 5000,
    }).warnings,
  ).toEqual([
    always,
    'Middle ends on 31 December and is not charged again.',
    '5,000 bought credits are lost after that date and are not refunded.',
    'Its audiences stay on the ad platforms until that date. Then Swiftwing deletes them there.',
  ]);
});
