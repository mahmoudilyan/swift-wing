import type { WorkflowOptions, WorkflowRule } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import {
  changeRuleField,
  changeRuleOperator,
  chooseRuleState,
  listOperators,
  listRuleFields,
  listStates,
  readRuleField,
  writeRuleField,
} from './edit-rule.ts';
import { isSame } from './is-same.ts';
import { listMessageFields, showMessage, storeMessage } from './message-fields.ts';
import { readTime } from './read-time.ts';
import { listReferences, readReference, writeReference } from './references.ts';
import { createStart, createStep, listStartChoices, listStepChoices } from './step-choices.ts';

const price = { priceMicros: 4000, exact: true, setUp: true };
const options: WorkflowOptions = {
  isSample: false,
  lists: [],
  audiences: [],
  signals: [],
  find: { work_email: price, phone_number: price, company_domain: price, job_title: price },
  accounts: {
    hubspot: { state: 'not_set_up', name: null, since: null, readsCompanies: false },
    slack: { state: 'not_connected', name: null, since: null },
  },
  ads: { state: 'connected' },
  webhooks: { setUp: false, allowsPrivate: false, signingSecret: null },
  plan: { left: null },
};
const list = {
  id: 'list',
  name: 'Clinics',
  live: false,
  columns: [
    { id: 'c1', name: 'Company', field: 'company' as const, output: null },
    { id: 'c2', name: 'Notes', field: null, output: null },
    { id: 'c3', name: 'Notes', field: null, output: null },
  ],
};

test('compares definitions whatever the order of their keys', () => {
  expect(isSame({ a: 1, b: { c: 2, d: undefined } }, { b: { c: 2 }, a: 1 })).toBe(true);
  expect(isSame({ a: [1, 2] }, { a: [2, 1] })).toBe(false);
});

test('finds steps by name and note, and marks the ones that are not set up', () => {
  const names = (search: string) =>
    listStepChoices(options, search).flatMap(({ choices }) => choices.map(({ name }) => name));

  expect(listStepChoices(options).map(({ title }) => title)).toEqual([
    'Look up',
    'Decide',
    'Send on',
  ]);
  expect(names('WAIT')).toEqual(['Wait']);
  expect(names('credits a lead')).toHaveLength(4);
  expect(names('pigeon')).toEqual([]);
  const [hubspot] = listStepChoices(options, 'hubspot').flatMap(({ choices }) => choices);
  expect(hubspot).toMatchObject({ isSetUp: false, note: 'Not set up on this server' });
  const [slack] = listStepChoices(options, 'slack').flatMap(({ choices }) => choices);
  expect(slack).toMatchObject({ isSetUp: true, note: 'One message, or one a lead' });
});

test('starts steps with what most people want', () => {
  expect(createStep('company_domain', () => 'id')).toEqual({
    id: 'id',
    type: 'find',
    output: 'company_domain',
    inputs: { company: { kind: 'field', field: 'company' } },
    skipWhenFilled: true,
  });
  expect(createStep('if_else', () => 'id')).toMatchObject({
    rules: [{ operator: 'is_not', value: { kind: 'state', state: 'empty' } }],
  });
});

test('a signal starts leads from any list', () => {
  const [events] = listStartChoices();
  expect(events?.choices.at(-1)).toMatchObject({ type: 'signal_happens', icon: 'signals' });
  expect(createStart('signal_happens', { type: 'by_hand', sheetId: 'list' })).toEqual({
    type: 'signal_happens',
    sheetId: null,
    signalId: null,
  });
});

test('keeps the list when another start is chosen', () => {
  const start = createStart('schedule', { type: 'by_hand', sheetId: 'list' });
  expect(start).toMatchObject({ type: 'schedule', sheetId: 'list', time: '06:00' });
  expect(createStart('schedule', start)).toBe(start);
});

const rule: WorkflowRule = {
  id: 'rule',
  field: { kind: 'field', field: 'work_email' },
  operator: 'is',
  value: { kind: 'state', state: 'verified' },
};

test('keeps a rule possible when its field or comparison changes', () => {
  const size = { kind: 'field', field: 'company_size' } as const;
  expect(changeRuleField(rule, size).value).toEqual({ kind: 'text', texts: [] });
  expect(listOperators({ field: size })).toHaveLength(6);

  const over = changeRuleOperator({ ...rule, field: size }, 'is_over');
  expect(over.value).toEqual({ kind: 'number', number: null });
  expect(changeRuleField(over, rule.field)).toMatchObject({
    operator: 'is',
    value: { kind: 'text', texts: [] },
  });

  expect(changeRuleOperator(rule, 'contains').value).toEqual({ kind: 'text', texts: [] });
  expect(listStates({ ...rule, operator: 'contains' })).toEqual([]);
  expect(chooseRuleState(rule, 'empty').value).toEqual({ kind: 'state', state: 'empty' });
  expect(chooseRuleState({ ...rule, field: size }, 'verified').value).toBe(rule.value);
});

test('a rule about HubSpot needs no value, and gets one again with another field', () => {
  const asks = changeRuleField({ ...rule, operator: 'contains' }, { kind: 'hubspot' });
  expect(asks).toMatchObject({
    ...{ field: { kind: 'hubspot' }, operator: 'is', value: { kind: 'state', state: 'known' } },
  });
  expect(listOperators(asks).map(({ label }) => label)).toEqual([
    ...['has this lead already', "doesn't have this lead yet"],
  ]);
  expect(listStates(asks)).toEqual([]);
  expect(changeRuleOperator(asks, 'is_not')).toEqual({ ...asks, operator: 'is_not' });
  expect(changeRuleField(asks, rule.field).value).toEqual({ kind: 'text', texts: [] });

  expect(listRuleFields(asks.field, list).at(-1)).toEqual({ value: 'hubspot', label: 'HubSpot' });
  expect(readRuleField(writeRuleField(asks.field))).toEqual(asks.field);
  expect(readRuleField(writeRuleField(rule.field))).toEqual(rule.field);
});

test('offers fields, columns without a field, and a deleted column that is still chosen', () => {
  const chosen = { kind: 'column', columnId: 'gone' } as const;
  expect(listReferences({ fields: ['name'], list, chosen })).toEqual([
    { value: 'field:name', label: 'Name' },
    { value: 'column:c2', label: 'Notes' },
    { value: 'column:c3', label: 'Notes' },
    { value: 'column:gone', label: 'A deleted column' },
  ]);
  expect(readReference(writeReference(chosen))).toEqual(chosen);
  expect(readReference('field:shoe_size')).toBeNull();
});

test('offers every field of a lead in a message, with or without a list', () => {
  const withoutList = listMessageFields(undefined).map(({ label }) => label);
  expect(withoutList).toEqual(expect.arrayContaining(['Name', 'Company', 'Work email']));
  expect(listMessageFields(list).map(({ label }) => label)).toEqual([
    ...withoutList,
    'Notes',
    'Notes 2',
  ]);
});

test('shows names in a message and stores keys', () => {
  const fields = listMessageFields(list);
  const stored = 'New: {{company}}, {{column:c2}}, {{column:c3}} and {{other}}';
  const shown = 'New: {{Company}}, {{Notes}}, {{Notes 2}} and {{other}}';
  expect(showMessage(stored, fields)).toBe(shown);
  expect(storeMessage(shown, fields)).toBe(stored);
});

test.each([
  ['6', '06:00'],
  ['0630', '06:30'],
  ['18.45', '18:45'],
  ['24:00', undefined],
  ['6:75', undefined],
  ['soon', undefined],
])('reads the time %s', (text, time) => {
  expect(readTime(text)).toBe(time);
});
