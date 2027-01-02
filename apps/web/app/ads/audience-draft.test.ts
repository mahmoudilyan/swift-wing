import type { AudienceDetail, PlatformConnection } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import {
  checkValues,
  isAudienceField,
  listKeptPlatforms,
  readDraft,
  readValues,
  startDraft,
  suggestName,
} from './audience-draft.ts';
import type { AudienceDraft, DraftContext } from './audience-draft.ts';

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

function grant(draft: AudienceDraft, within: DraftContext = context): AudienceDraft {
  const { listId: list, match, platforms } = readValues(draft, within);
  const consent = { listId: list, match, platforms };
  return { ...draft, permission: consent, googlePermission: consent };
}

test('a new audience starts with every connected platform and what they match by', () => {
  expect(readValues(startDraft(listId), context)).toEqual({
    listId,
    name: 'Freight buyers 2',
    platforms: ['linkedin', 'meta'],
    match: { name: true, email: true, phone: false },
    hasPermission: false,
    hasGooglePermission: false,
  });
  expect(readValues(startDraft(listId), { ...context, withPhone: 1 }).match.phone).toBe(true);
  const metaOnly = { ...startDraft(listId), platforms: { linkedin: false } };
  expect(readValues(metaOnly, context).match).toEqual({ name: false, email: true, phone: false });
  const linkedinOnly = { ...startDraft(listId), platforms: { meta: false } };
  expect(readValues(linkedinOnly, { ...context, withPhone: 9 }).match.phone).toBe(false);
});

test('permission is about these people on these platforms', () => {
  const granted = grant(startDraft(listId));
  expect(readValues(granted, context).hasPermission).toBe(true);
  expect(readValues({ ...granted, match: { phone: true } }, context).hasPermission).toBe(true);
  expect(readValues({ ...granted, listId: 'other' }, context).hasPermission).toBe(false);
  expect(readValues({ ...granted, platforms: { meta: false } }, context).hasPermission).toBe(false);

  const accounts = [account('linkedin'), account('meta'), account('google_ads')];
  expect(readValues(granted, { ...context, accounts }).hasPermission).toBe(false);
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
  withoutEmailCount: 0,
  emailColumnId: null,
  hasCompanyCountries: true,
};

test('settings keep a platform that signed out, and ask again only for something new', () => {
  const draft = readDraft(detail);
  const settings: DraftContext = { ...context, kept: ['linkedin', 'google_ads'] };
  expect(readValues(draft, settings)).toMatchObject({
    platforms: ['linkedin', 'google_ads'],
    hasPermission: true,
    hasGooglePermission: true,
  });

  const changed = (change: Partial<AudienceDraft>) =>
    readValues({ ...draft, ...change }, settings).hasPermission;
  expect(changed({ platforms: { google_ads: false } })).toBe(true);
  expect(changed({ match: { name: false, email: true, phone: false } })).toBe(true);
  expect(changed({ platforms: { meta: true } })).toBe(false);
  expect(changed({ match: { name: true, email: true, phone: true } })).toBe(false);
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
  expect(readValues({ ...draft, platforms: { google_ads: true } }, settings)).toMatchObject({
    hasPermission: false,
    hasGooglePermission: false,
  });
});

test('a taken name gets the next free number and stays short enough', () => {
  expect(suggestName('Buyers', [])).toBe('Buyers');
  expect(suggestName('Buyers', ['BUYERS', 'buyers 2'])).toBe('Buyers 3');
  const long = 'x'.repeat(120);
  expect(suggestName(long, ['x'.repeat(100)])).toBe(`${'x'.repeat(98)} 2`);
});

test('every rule has its own words', () => {
  const empty = readValues(startDraft(null), { ...context, accounts: [] });
  expect(checkValues(empty, [])).toMatchObject({
    list: 'Choose a list.',
    platforms: 'Choose where to send it.',
    permission: 'Tick this to go on. You need their permission, or another legal reason.',
    name: 'Give the audience a name.',
  });

  const values = readValues(grant(startDraft(listId)), context);
  expect(checkValues(values, [])).toEqual({});
  expect(checkValues({ ...values, name: ' FREIGHT buyers 2 ' }, ['Freight buyers 2'])).toEqual({
    name: 'You already have an audience with this name.',
  });
  expect(checkValues({ ...values, name: 'x'.repeat(101) }, [])).toEqual({
    name: 'Use 100 characters or fewer.',
  });
  const phoneOnly = { name: false, email: false, phone: true };
  expect(checkValues({ ...values, match: phoneOnly }, []).match).toBe(
    'LinkedIn needs work email, or name and company.',
  );
  const nothing = { name: false, email: false, phone: false };
  expect(checkValues({ ...values, match: nothing }, []).match).toBe('Choose at least one.');
});

test('the countries of the company are asked for only while no answer is stored', () => {
  const draft = grant({ ...startDraft(listId), companyCountries: ['DE'] });
  const unanswered = { ...context, companyCountries: null };
  const missing = readValues({ ...draft, companyCountries: [] }, unanswered);
  expect(missing.companyCountries).toEqual([]);
  expect(checkValues(missing, [])).toEqual({ companyCountries: 'Choose at least one country.' });

  const chosen = readValues(draft, unanswered);
  expect(chosen.companyCountries).toEqual(['DE']);
  expect(checkValues(chosen, [])).toEqual({});

  const answered = readValues(draft, context);
  expect(answered).not.toHaveProperty('companyCountries');
  expect(checkValues(answered, [])).toEqual({});
  expect(isAudienceField('companyCountries')).toBe(true);
});
