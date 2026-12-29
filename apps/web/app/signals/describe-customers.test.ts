import { expect, test } from 'vitest';
import { createOptions, createTracked } from '../../tests/signal-example.ts';
import { describeCustomerChoice, describeWaitingSignals } from './describe-customers.ts';

const moments = { now: new Date('2026-12-28T12:00:00Z'), timeZone: 'UTC' };
const { hubspot } = createOptions().accounts;

test('says beside the choice what HubSpot still needs', () => {
  const connected = { ...hubspot, state: 'connected', readsCompanies: true } as const;
  const since = '2026-12-23T09:00:00.000Z';
  expect(describeCustomerChoice(connected, moments)).toMatchObject({
    ...{ canChoose: true, isFailed: false, connect: undefined },
  });
  expect(describeCustomerChoice({ ...connected, readsCompanies: false }, moments)).toEqual({
    ...{ canChoose: false, isFailed: false, connect: 'Sign in once more' },
    note: 'Swiftwing may not read companies in your HubSpot yet. An admin has to sign in once more. Signals that leave out customers wait until then.',
  });
  const signedOut = { ...connected, state: 'signed_out', since } as const;
  expect(describeCustomerChoice(signedOut, moments)).toEqual({
    ...{ canChoose: true, isFailed: true, connect: 'Sign in again' },
    note: 'HubSpot signed you out on 23 December. Signals that leave out customers wait until you sign in again.',
  });
  expect(describeCustomerChoice({ ...signedOut, readsCompanies: false }, moments)).toMatchObject({
    canChoose: false,
  });
  expect(describeCustomerChoice(hubspot, moments)).toMatchObject({
    ...{ canChoose: false, note: "HubSpot isn't connected.", connect: 'Connect' },
  });
  expect(describeCustomerChoice({ ...hubspot, state: 'not_set_up' }, moments)).toMatchObject({
    ...{ canChoose: false, connect: undefined },
  });
});

test('sums up what waits for HubSpot, and what to do', () => {
  const waitFor = (waiting: number) =>
    createTracked({
      check: { state: 'hubspot_not_ready', obstacle: 'signed_out', since: null, waiting },
    });
  expect(describeWaitingSignals([createTracked()])).toBeUndefined();
  expect(describeWaitingSignals([createTracked(), waitFor(0)])).toEqual({
    title: 'HubSpot signed you out',
    text: '1 signal leaves out customers and does nothing without HubSpot. What comes in now waits until then.',
    wayOut: { words: 'Sign in again', to: '/settings/integrations/hubspot' },
  });
  expect(describeWaitingSignals([waitFor(1)])?.text).toContain('1 company or person waits, and');
  expect(describeWaitingSignals([waitFor(1200), waitFor(3)])?.text).toBe(
    '2 signals leave out customers and do nothing without HubSpot. 1,203 companies and people wait, and go on by themselves after that.',
  );
});

test('says what to do when HubSpot is connected and does not answer', () => {
  const silent = (waiting: number) =>
    createTracked({ check: { state: 'hubspot_silent', waiting } });
  expect(describeWaitingSignals([createTracked(), silent(1), silent(3)])).toEqual({
    title: "HubSpot doesn't say who is a customer",
    text: '4 companies and people wait, some for over an hour. Swiftwing keeps asking. If this goes on, an admin can disconnect HubSpot and connect it again. Or turn off "Customers in HubSpot" in the signal, and they go on without an answer.',
    wayOut: { words: 'See HubSpot', to: '/settings/integrations/hubspot' },
  });
  expect(describeWaitingSignals([silent(1)])?.text).toMatch(
    /^1 company or person has waited for over an hour\. .* in the signal, and it goes on without an answer\.$/,
  );
});
