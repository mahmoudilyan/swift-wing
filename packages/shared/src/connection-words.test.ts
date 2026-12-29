import { expect, test } from 'vitest';
import { describeSignInProblem } from './connection-words.ts';
import { isAdPlatform, platforms } from './workflow-context.ts';

test('a sign-in without permission names what is missing', () => {
  expect(describeSignInProblem('calendly', 'permission_missing')).toBe(
    "Calendly didn't give Swiftwing permission to read your meetings. Try again and allow everything it asks for.",
  );
});

test('only the ad platforms have audiences', () => {
  expect(platforms.filter(isAdPlatform)).toEqual(['linkedin', 'meta', 'google_ads']);
});
