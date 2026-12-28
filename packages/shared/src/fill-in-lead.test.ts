import { expect, test } from 'vitest';
import type { LeadFacts } from './evaluate-rules.ts';
import { fillMapping, fillMessage } from './fill-in-lead.ts';

const columnId = '0b8f1df0-6f0e-4d3e-9a0c-2f6d6f1f0a01';
const facts: LeadFacts = {
  fields: { company: 'Alder & Rowe', work_email: 'ada@alder.example', first_name: 'Ada' },
  columns: { [columnId]: 'Asked for a call' },
  isEmailVerified: true,
};

test('sends the value of the lead, the fixed value without one, and leaves the rest out', () => {
  const row = { label: 'Any', fixed: null };

  expect(
    fillMapping(
      [
        { ...row, property: 'firstname', source: { kind: 'field', field: 'first_name' } },
        { ...row, property: 'lastname', source: { kind: 'field', field: 'last_name' } },
        {
          ...row,
          property: 'country',
          source: { kind: 'field', field: 'country' },
          fixed: 'Ireland',
        },
        { ...row, property: 'notes', source: { kind: 'column', columnId } },
        { ...row, property: 'lifecyclestage', source: null, fixed: 'lead' },
      ],
      facts,
    ),
  ).toEqual({
    email: 'ada@alder.example',
    firstname: 'Ada',
    country: 'Ireland',
    notes: 'Asked for a call',
    lifecyclestage: 'lead',
  });
});

test('writes the values of the lead into a message', () => {
  const message = `New lead  {{company}}: {{column:${columnId}}} {{column:${crypto.randomUUID()}}}`;

  expect(fillMessage(message, facts)).toBe('New lead Alder & Rowe: Asked for a call');
  expect(fillMessage('{{company}}', facts, (value) => value.replaceAll('&', '&amp;'))).toBe(
    'Alder &amp; Rowe',
  );
});

test('names the lead in a message without knowing its list', () => {
  expect(fillMessage('{{first_name}}, {{work_email}}, {{shoe_size}}', facts)).toBe(
    'Ada, ada@alder.example, {{shoe_size}}',
  );
});
