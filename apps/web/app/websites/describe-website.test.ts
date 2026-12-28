import { installProblems } from '@swift-wing/shared';
import type { InstallProblem, Site } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { newSiteExample, siteExample, writeCheck } from '../../tests/site-example.ts';
import { listCheckViews } from './describe-check.ts';
import { describeRemoval } from './describe-removal.ts';
import { describeSite, isSilent } from './describe-site.ts';
import {
  findGuide,
  installGuides,
  writeCode,
  writeInstructions,
  writeMail,
} from './install-guides.ts';
import { privacyTexts } from './privacy-texts.ts';

const moments = { now: new Date('2026-12-28T12:00:00.000Z'), timeZone: 'UTC' };
const origin = 'https://app.swiftwing.example';
const place = { appUrl: `${origin}/`, publicKey: siteExample.publicKey };
const address = `${origin}/signals.js?site=${siteExample.publicKey}`;

test('a site is live, waits for its first visit, or went silent', () => {
  expect(describeSite(siteExample, moments)).toEqual({
    state: 'passed',
    note: 'Live. Last visit 2 minutes ago, 1,204 in 30 days',
  });
  expect(describeSite(newSiteExample, moments)).toEqual({
    state: 'waiting',
    note: 'No visit yet. Added on 23 December',
  });
  const silent = { ...siteExample, lastVisitAt: '2026-12-26T12:00:00.000Z' };
  expect(describeSite(silent, moments)).toEqual({
    state: 'failed',
    note: 'No visits for 48 hours. 1,204 in 30 days',
  });
  expect(isSilent({ lastVisitAt: '2026-12-26T12:00:01.000Z' }, moments.now)).toBe(false);
  expect(describeSite({ ...silent, lastVisitAt: '2026-12-18T12:00:00.000Z' }, moments).note).toBe(
    'No visits for 10 days. 1,204 in 30 days',
  );
});

function look(site: Site | null, isChecking = false) {
  return listCheckViews(site, { isChecking, moments, origin });
}

test('nothing is judged before the first check, and the first row runs during one', () => {
  expect(look(null).map(({ state }) => state)).toEqual(Array(4).fill('waiting'));
  expect(look(siteExample, true).map(({ state }) => state)).toEqual([
    'running',
    'waiting',
    'waiting',
    'waiting',
  ]);
});

test('a check that waits for a visit says so', () => {
  const views = look({ ...newSiteExample, check: writeCheck(null) });
  expect(views.map(({ name, note, state }) => `${state}: ${name}. ${note}`)).toEqual([
    'passed: The site answers. In 0.4 seconds, at www.kestrelrobotics.example',
    'passed: The code is on the page. Once, and it is yours',
    'passed: The browser may load it. No security rule in the way',
    'waiting: A visit comes in. Open the site in another tab to make one',
  ]);
});

test('a visit after the check turns its row by itself', () => {
  const views = look({ ...siteExample, check: writeCheck(null) });
  expect(views[3]).toMatchObject({ state: 'passed', note: 'The last one: 2 minutes ago' });
  const old = { ...siteExample, lastVisitAt: '2026-12-20T12:00:00.000Z', check: writeCheck(null) };
  expect(look(old)[3]).toMatchObject({ state: 'waiting', note: 'The last one: 20 Dec' });
});

const failures: [InstallProblem, 'page' | 'code' | 'load'][] = [
  ['no_answer', 'page'],
  ['other_address', 'page'],
  ['code_missing', 'code'],
  ['code_twice', 'code'],
  ['other_key', 'code'],
  ['script_blocked', 'load'],
  ['sending_blocked', 'load'],
];

test.each(failures)('%s fails its row, says how to go on and leaves the rest', (problem, step) => {
  const views = look({ ...newSiteExample, check: writeCheck(step, problem) });
  const failed = views.filter(({ state }) => state === 'failed');
  expect(failed).toHaveLength(1);
  expect(failed[0]?.step).toBe(step);
  expect(failed[0]?.help).toMatch(/\.$/);
  const after = views.slice(views.findIndex(({ state }) => state === 'failed') + 1);
  expect(after.every(({ note }) => note === 'Not checked, because one above failed')).toBe(true);
});

test('the other problems only explain a row', () => {
  const failing = new Set(failures.map(([problem]) => problem));
  expect(installProblems.filter((problem) => !failing.has(problem))).toEqual([
    'tag_manager',
    'after_consent',
    'no_visit',
  ]);
});

test('every guide gives code that loads the script of the website', () => {
  for (const guide of installGuides) {
    expect(writeCode(guide, place)).toContain(address);
    expect(guide.steps.length).toBeGreaterThan(1);
  }
  expect(writeCode(findGuide('any'), place)).toBe(`<script async src="${address}"></script>`);
  expect(writeCode(findGuide('salla'), place)).not.toContain('<script');
  expect(findGuide('unknown').id).toBe('any');
});

test('the instructions reach a developer whole', () => {
  const text = writeInstructions(findGuide('shopify'), place, siteExample.domain);
  expect(text).toContain(address);
  expect(text).toContain('1. In your Shopify admin');
  expect(text).toContain(`allow ${origin} in script-src and connect-src`);
  const mail = new URL(writeMail(text, siteExample.domain));
  expect(mail.searchParams.get('body')).toBe(text);
  expect(mail.searchParams.get('subject')).toBe('A line of code for kestrelrobotics.example');
});

test('removing a website names the signals that use it', () => {
  const name = (count: number) =>
    Array.from({ length: count }, (_, index) => ({ id: String(index), name: `S${index + 1}` }));
  expect(describeRemoval([])).toMatch(/^No signal uses it\./);
  expect(describeRemoval(name(1))).toMatch(/^The signal “S1” uses it/);
  expect(describeRemoval(name(2))).toMatch(/^The signals “S1” and “S2” use it/);
  expect(describeRemoval(name(7))).toContain('“S5”, and 2 more use it');
});

test('both privacy texts name the same periods', () => {
  for (const text of Object.values(privacyTexts)) {
    expect(text).toContain('Swiftwing');
    expect(text).toContain('IP');
    expect(text).toContain('30');
    expect(text).toContain('90');
  }
});
