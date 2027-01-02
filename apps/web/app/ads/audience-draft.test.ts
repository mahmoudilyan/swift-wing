import type {
  AudienceDetail,
  Estimate,
  LeftOutReason,
  PlatformConnection,
} from '@swift-wing/shared';
import { expect, test } from 'vitest';
import {
  checkValues,
  findNobody,
  isAudienceField,
  listKeptPlatforms,
  readDraft,
  readValues,
  startDraft,
  suggestName,
} from './audience-draft.ts';
import type { DraftContext } from './audience-draft.ts';

const listId = '0193b4c0-0000-7000-8000-000000000001';

function account(
  platform: PlatformConnection['platform'],
  state: PlatformConnection['state'] = 'connected',
): PlatformConnection {
  return {
    platform,
    state,
    connection: null,
    needsSignIn: false,
    meetingsOf: null,
    audienceCount: 0,
    workflowCount: 0,
    stoppedAt: null,
  };
}

const context: DraftContext = {
  accounts: [account('linkedin'), account('meta'), account('google_ads', 'signed_out')],
  lists: [{ id: listId, name: 'Freight buyers', leadCount: 400 }],
  names: ['freight buyers'],
  companyCountries: ['US'],
  kept: null,
  withPhone: 0,
};

const fresh = { kept: null, names: [] };

test('a new audience starts with every connected platform and what they match by', () => {
  expect(readValues(startDraft(listId), context)).toEqual({
    listId,
    name: 'Freight buyers 2',
    platforms: ['linkedin', 'meta'],
    match: { name: true, email: true, phone: false },
  });
  expect(readValues(startDraft(listId), { ...context, withPhone: 1 }).match.phone).toBe(true);
  const metaOnly = { ...startDraft(listId), platforms: { linkedin: false } };
  expect(readValues(metaOnly, context).match).toEqual({ name: false, email: true, phone: false });
  const linkedinOnly = { ...startDraft(listId), platforms: { meta: false } };
  expect(readValues(linkedinOnly, { ...context, withPhone: 9 }).match.phone).toBe(false);
});

const detail: AudienceDetail = {
  id: listId,
  name: 'Freight buyers',
  list: { id: listId, name: 'Freight buyers', isDeleted: false },
  targets: (['linkedin', 'google_ads'] as const).map((platform) => ({
    id: listId,
    platform,
    accountName: null,
    state: 'up_to_date',
    failure: null,
    matched: null,
    leadCount: 0,
    leavingCount: 0,
    isConnected: true,
    lastSyncedAt: null,
    isRemoved: false,
  })),
  match: { name: true, email: true, phone: false },
  isPaused: false,
  isDeleted: false,
  dailyMinute: 0,
  createdByName: 'Ines Falk',
  createdAt: '2026-12-19T08:52:00Z',
  hasCompanyCountries: true,
  closingCountries: [],
  leftOut: [],
  unconfirmed: [],
};

test('settings keep a platform that signed out, and need no list', () => {
  const settings: DraftContext = { ...context, kept: ['linkedin', 'google_ads'] };
  const values = readValues(readDraft(detail), settings);
  expect(values.platforms).toEqual(['linkedin', 'google_ads']);

  const lists = [null, { id: listId, name: 'Freight buyers', isDeleted: true }];
  for (const list of lists) {
    const without = readValues(readDraft({ ...detail, list }), settings);
    expect(without.listId).toBeNull();
    expect(checkValues(without, { ...settings, names: [] })).toEqual({});
  }
});

test('a platform that kept its audience after it was taken off starts unticked', () => {
  const targets = detail.targets.map((target) => ({
    ...target,
    isRemoved: target.platform === 'google_ads',
  }));
  const draft = readDraft({ ...detail, targets });
  const accounts = [account('linkedin'), account('google_ads')];
  const settings: DraftContext = { ...context, accounts, kept: listKeptPlatforms(targets) };
  expect(readValues(draft, settings).platforms).toEqual(['linkedin']);
  expect(readValues({ ...draft, platforms: { google_ads: true } }, settings).platforms).toEqual([
    'linkedin',
    'google_ads',
  ]);
});

test('a taken name gets the next free number and stays short enough', () => {
  expect(suggestName('Buyers', [])).toBe('Buyers');
  expect(suggestName('Buyers', ['BUYERS', 'buyers 2'])).toBe('Buyers 3');
  const long = 'x'.repeat(120);
  expect(suggestName(long, ['x'.repeat(100)])).toBe(`${'x'.repeat(98)} 2`);
});

test('every rule has its own words', () => {
  const empty = readValues(startDraft(null), { ...context, accounts: [] });
  expect(checkValues(empty, fresh)).toMatchObject({
    list: 'Choose a list.',
    platforms: 'Choose where to send it.',
    name: 'Give the audience a name.',
  });

  const values = readValues(startDraft(listId), context);
  expect(checkValues(values, fresh)).toEqual({});
  expect(
    checkValues(
      { ...values, name: ' FREIGHT buyers 2 ' },
      { kept: null, names: ['Freight buyers 2'] },
    ),
  ).toEqual({
    name: 'You already have an audience with this name.',
  });
  expect(checkValues({ ...values, name: 'x'.repeat(101) }, fresh)).toEqual({
    name: 'Use 100 characters or fewer.',
  });
  const phoneOnly = { name: false, email: false, phone: true };
  expect(checkValues({ ...values, match: phoneOnly }, fresh).match).toBe(
    'LinkedIn needs work email, or name and company.',
  );
  const nothing = { name: false, email: false, phone: false };
  expect(checkValues({ ...values, match: nothing }, fresh).match).toBe('Choose at least one.');
});

test('the countries of the company are asked for only while no answer is stored', () => {
  const draft = { ...startDraft(listId), companyCountries: ['DE'] };
  const unanswered = { ...context, companyCountries: null };
  const missing = readValues({ ...draft, companyCountries: [] }, unanswered);
  expect(missing.companyCountries).toEqual([]);
  expect(checkValues(missing, fresh)).toEqual({ companyCountries: 'Choose at least one country.' });

  const chosen = readValues(draft, unanswered);
  expect(chosen.companyCountries).toEqual(['DE']);
  expect(checkValues(chosen, fresh)).toEqual({});

  const answered = readValues(draft, context);
  expect(answered).not.toHaveProperty('companyCountries');
  expect(checkValues(answered, fresh)).toEqual({});
  expect(isAudienceField('companyCountries')).toBe(true);
});

function countWithoutDetails(
  leadCount: number,
  groups: Partial<Record<LeftOutReason, number>>,
): Estimate {
  const leftOut = (['do_not_contact', 'no_details'] as const).map((reason) => ({
    ...{ country: 'US', reason, count: groups[reason] ?? 0 },
  }));
  const nobody = { waiting: 0, given: null };
  const counted = { upTo: 0, about: null, nobodyBecause: null, leftOut, withoutTicks: [] };
  return {
    ...{ leadCount, withNameAndCompany: 0, withEmail: 0, withPhone: 0 },
    platforms: [{ platform: 'meta', ...counted }],
    needs: {
      ...{ answers: [], otherAnswers: 0, hasUsPeople: false, hasGooglePeople: false },
      ...{ agreement: nobody, usNotice: nobody, google: nobody, waitingFor: [] },
    },
  };
}

test('a list needs an email or a phone only when somebody who can be contacted has none', () => {
  expect(findNobody(undefined)).toBe(false);
  expect(findNobody(countWithoutDetails(0, {}))).toBe(true);
  expect(findNobody(countWithoutDetails(3, { no_details: 2, do_not_contact: 1 }))).toBe(true);
  expect(findNobody(countWithoutDetails(3, { do_not_contact: 3 }))).toBe(false);
  expect(findNobody({ ...countWithoutDetails(3, {}), withPhone: 1 })).toBe(false);
});

test('the reason stays open while no platform is counted, unless the list is empty', () => {
  expect(findNobody({ ...countWithoutDetails(3, {}), platforms: [] })).toBe(false);
  expect(findNobody({ ...countWithoutDetails(0, {}), platforms: [] })).toBe(true);
});
