import { expect, test } from 'vitest';
import {
  createAccount,
  createSignedOut,
  createUse,
  exampleNow,
  freshIntegrations,
  usedIntegrations,
  writeId,
} from '../../tests/integration-example.ts';
import { calendlyReach } from '../connect/describe-accounts.ts';
import { describeDisconnect, describeStopping } from './describe-disconnect.ts';
import { describeReturn, findWorstNotice } from './describe-integration-notice.ts';
import { listIntegrationGroups, searchIntegrations } from './describe-integrations.ts';
import type { LoadedIntegrations } from './describe-integrations.ts';

const moments = { now: new Date(exampleNow), timeZone: 'UTC' };

function listNotes(loaded: LoadedIntegrations) {
  return Object.fromEntries(
    listIntegrationGroups(loaded, moments).flatMap(({ rows }) =>
      rows.map(({ name, note, state }) => [name, [note, state?.words]]),
    ),
  );
}

test('a new workspace reads what each integration would do', () => {
  expect(listNotes(freshIntegrations)).toEqual({
    'Website script': ['Tells you which companies visit, and who sends a form', undefined],
    Calendly: [
      `Reads who books or cancels a meeting, and when it starts. Changes nothing there. ${calendlyReach}.`,
      undefined,
    ],
    HubSpot: ['Creates and updates contacts', undefined],
    Slack: ['Posts messages to a channel', undefined],
    LinkedIn: ['Matches by work email, or by name and company', undefined],
    Meta: ['Facebook and Instagram. Matches by email or phone', undefined],
    'Google Ads': ['Matches by email or phone', undefined],
    Webhooks: ['Sends each lead or signal to an address of yours', undefined],
    Zapier: ['Through a webhook, to thousands of tools', undefined],
    Make: ['Through a webhook, as a step in a scenario', undefined],
    n8n: ['Through a webhook, also on your own server', undefined],
  });
});

test('an integration in use says who uses it and when it last worked', () => {
  expect(listNotes(usedIntegrations)).toMatchObject({
    'Website script': ['kestrel.example, last visit 2 minutes ago', 'Live'],
    Calendly: ['Ines Falk. 1 signal', 'Connected'],
    HubSpot: ['kestrel-robotics. 1 workflow and 1 signal', 'Connected'],
    Slack: ['Signed out on 23 December', undefined],
    LinkedIn: ['Kestrel Robotics. 2 audiences', 'Connected'],
    Meta: ['Not set up on this server', undefined],
    Webhooks: ['2 addresses, last called 3 hours ago', 'In use'],
  });
});

test.each([
  [[null], 'one.example, waiting for the first visit', 'Waiting'],
  [['2026-12-25T10:00:00Z'], 'one.example, last visit 25 Dec', 'No visits'],
  [['2026-12-28T11:59:40Z', null], '2 websites, last visit just now', 'Live'],
])('websites with the visits %j', (visits, note, words) => {
  const sites = visits.map((lastVisitAt, index) => ({
    id: writeId(index),
    domain: index === 0 ? 'one.example' : 'two.example',
    lastVisitAt,
  }));
  expect(listNotes({ ...freshIntegrations, sites })['Website script']).toEqual([note, words]);
});

test('a server without a signing key offers no webhook', () => {
  const notes = listNotes({ ...freshIntegrations, webhook: { setUp: false, addressCount: 0 } });
  expect(notes['Webhooks']).toEqual(['Not set up on this server', undefined]);
  expect(notes['Zapier']).toEqual(['Not set up on this server', undefined]);
});

test('an address that was never called says who uses it', () => {
  const loaded = {
    ...freshIntegrations,
    uses: [createUse('webhook', 'signal', 'Pricing')],
    webhook: { setUp: true, addressCount: 1 },
  };
  expect(listNotes(loaded)['Webhooks']).toEqual(['1 address, used by 1 signal', 'In use']);
});

test.each([
  ['slack', ['Slack']],
  ['  ZAP ', ['Zapier']],
  ['signals', ['Website script', 'Calendly']],
  ['ad platforms', ['LinkedIn', 'Meta', 'Google Ads']],
  ['pipedrive', []],
])('searching for %j', (search, names) => {
  const groups = listIntegrationGroups(freshIntegrations, moments);
  expect(
    searchIntegrations(groups, search).flatMap(({ rows }) => rows.map(({ name }) => name)),
  ).toEqual(names);
});

test('only the worst problem is announced', () => {
  expect(findWorstNotice(usedIntegrations, moments)).toMatchObject({
    platform: 'slack',
    title: 'Slack signed you out',
    text: "1 workflow and 1 signal can't post until you do.",
    action: 'Sign in to Slack again',
  });
  const endsSoon = createAccount({
    platform: 'linkedin',
    connection: {
      id: writeId(1),
      accountName: 'Kestrel',
      signedOutAt: null,
      signInEndsAt: '2026-12-30T12:00:00Z',
    },
  });
  const accounts = [endsSoon, createSignedOut({ platform: 'meta', audienceCount: 1 })];
  expect(findWorstNotice({ ...freshIntegrations, accounts }, moments)?.platform).toBe('meta');
  expect(findWorstNotice({ ...freshIntegrations, accounts: [endsSoon] }, moments)?.title).toBe(
    'LinkedIn signs you out on 30 December',
  );
  expect(findWorstNotice(freshIntegrations, moments)).toBeUndefined();
});

test('a platform that is gone matters while something sends to it', () => {
  const uses = [createUse('hubspot', 'signal', 'Pricing')];
  expect(findWorstNotice({ ...freshIntegrations, uses }, moments)).toMatchObject({
    title: 'HubSpot is disconnected',
    text: "1 signal can't use it until you do.",
    action: 'Connect HubSpot',
  });
});

test('a signed-out Calendly tells which signals hear nothing', () => {
  const uses = [createUse('calendly', 'signal', 'Books a meeting')];
  const accounts = [createSignedOut({ platform: 'calendly' })];
  const loaded = { ...freshIntegrations, accounts, uses };
  expect(findWorstNotice(loaded, moments)).toMatchObject({
    title: 'Calendly signed you out',
    text: "1 signal can't hear of meetings until you do.",
    action: 'Sign in to Calendly again',
  });
  expect(describeReturn(loaded, 'calendly')).toBe('1 signal can use it now.');
});

test('coming back says what can be sent again', () => {
  expect(describeReturn(usedIntegrations, 'slack')).toBe(
    '1 workflow and 1 signal can use it now. A lead that stopped there can be sent again from its workflow.',
  );
  expect(describeReturn(usedIntegrations, 'linkedin')).toBeUndefined();
  expect(describeReturn(freshIntegrations, 'slack')).toBeUndefined();
});

test('disconnecting names what stops', () => {
  const audience = createUse('meta', 'audience', 'Buyers');
  expect(describeDisconnect('meta', [audience, audience, audience])).toBe(
    '3 audiences stop updating. People already in them stay there, and your ads keep running.',
  );
  expect(describeDisconnect('slack', [createUse('slack', 'workflow', 'Daily')])).toBe(
    '1 workflow stops at its Slack step until you connect it again.',
  );
  const meeting = createUse('calendly', 'signal', 'Books a meeting');
  expect(describeDisconnect('calendly', [meeting])).toBe(
    '1 signal is switched off, and stays off until you switch it on again.',
  );
  expect(describeDisconnect('calendly', [meeting, meeting])).toBe(
    '2 signals are switched off, and stay off until you switch them on again.',
  );
  expect(describeStopping('calendly', [meeting])).toBe(
    'The one above is switched off when you disconnect it.',
  );
  expect(describeStopping('calendly', [meeting, meeting])).toBe(
    'The 2 above are switched off when you disconnect it.',
  );
  expect(describeDisconnect('meta', [])).toBe('Nothing uses Meta now.');
  expect(describeStopping('meta', [audience])).toBe(
    'The one above stops updating when you disconnect it.',
  );
  expect(describeStopping('slack', [])).toBeUndefined();
});
