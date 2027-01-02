import { expect, test } from 'vitest';
import {
  describeTick,
  findMissingTicks,
  googleTick,
  listNeededTicks,
  listTickPlatforms,
  listUsedWays,
  readGivenTicks,
  usNoticeTick,
} from './ad-ticks.ts';

const byEmail = { name: false, email: true, phone: false };
const plugin = 'Tick box in our plugin';
const agreement = {
  kind: 'agreement',
  answers: [plugin],
  platforms: ['meta'],
  matchedBy: ['email'],
} as const;
const nothing = { answers: new Set(), hasUsNotice: false, hasGoogleTick: false };

test('a tick covers its platforms, and only the ways it was given for', () => {
  const given = { ...nothing, answers: new Set([plugin]) };
  expect(readGivenTicks([agreement], 'meta', byEmail)).toEqual(given);
  expect(readGivenTicks([agreement], 'meta', { ...byEmail, name: true })).toEqual(given);
  expect(readGivenTicks([agreement], 'meta', { ...byEmail, phone: true })).toEqual(nothing);
  expect(readGivenTicks([agreement], 'linkedin', byEmail)).toEqual(nothing);
  expect(
    readGivenTicks(
      (['us_notice', 'google_first_party', 'ads_use'] as const).map((kind) => ({
        ...agreement,
        kind,
        answers: [],
        platforms: ['google_ads'],
      })),
      'google_ads',
      byEmail,
    ),
  ).toEqual({ ...nothing, hasUsNotice: true, hasGoogleTick: true });
});

test('a person needs the tick of their level, and at Google its own one too', () => {
  const agreed = { level: 'agreement', answers: [plugin, 'On paper'] } as const;
  const american = { level: 'opt_out', answers: [] } as const;
  expect(listNeededTicks(agreed, 'meta')).toEqual(['agreement']);
  expect(listNeededTicks(american, 'linkedin')).toEqual(['us_notice']);
  expect(listNeededTicks(agreed, 'google_ads')).toEqual(['agreement', 'google_first_party']);

  const given = { answers: new Set(['On paper']), hasUsNotice: false, hasGoogleTick: false };
  expect(findMissingTicks(agreed, 'meta', given)).toEqual([]);
  expect(findMissingTicks(agreed, 'google_ads', given)).toEqual(['google_first_party']);
  expect(findMissingTicks(american, 'meta', given)).toEqual(['us_notice']);
  const other = { level: 'agreement', answers: ['on paper', 'On  paper'] } as const;
  expect(findMissingTicks(other, 'meta', given)).toEqual(['agreement']);
});

test('the tick for Google is about Google only, and only ways that a platform uses count', () => {
  const both = ['linkedin', 'google_ads'] as const;
  expect(listTickPlatforms('google_first_party', both)).toEqual(['google_ads']);
  expect(listTickPlatforms('agreement', both)).toEqual(both);
  const everyWay = { name: true, email: true, phone: true };
  expect(listUsedWays(['linkedin'], everyWay)).toEqual(['name', 'email']);
  expect(listUsedWays(['google_ads'], everyWay)).toEqual(['email', 'phone']);
  expect(listUsedWays(both, { ...everyWay, email: false })).toEqual(['name', 'phone']);
});

test('the sentence of a tick names the chosen platforms, Meta first', () => {
  const sentence = (platforms: string) =>
    `They gave us these details themselves and agreed to ads on ${platforms}. It was their choice, not a condition.`;
  expect(describeTick('agreement', ['meta'])).toBe(sentence('Meta'));
  expect(describeTick('agreement', ['linkedin', 'meta'])).toBe(sentence('Meta and LinkedIn'));
  expect(describeTick('agreement', ['google_ads', 'linkedin', 'meta'])).toBe(
    sentence('Meta, LinkedIn and Google Ads'),
  );
  expect(describeTick('us_notice', ['meta'])).toBe(usNoticeTick);
  expect(describeTick('google_first_party', ['google_ads'])).toBe(googleTick);
  expect(usNoticeTick).toBe(
    'Our privacy notice says that we share contact details with ad platforms. We follow opt-outs, including "Do not sell or share" requests, and put them on do not contact. The list has no sensitive details, such as health, religion, race or exact location, and nobody under 16.',
  );
  expect(googleTick).toBe(
    "These people gave us their details directly, and we accept Google's Customer Match policy",
  );
});
