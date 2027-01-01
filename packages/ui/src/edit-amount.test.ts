import { expect, test } from 'vitest';
import { editAmount, findCaret, formatAmount } from './edit-amount.ts';

test('shows thousands with commas and nothing for no amount', () => {
  expect(formatAmount(1234567)).toBe('1,234,567');
  expect(formatAmount(0)).toBe('0');
  expect(formatAmount(null)).toBe('');
});

test('keeps only the digits of a pasted amount', () => {
  expect(
    editAmount({ previous: '', next: ' $2,500.', caret: 8, isForwardDelete: false }).value,
  ).toBe(2500);
});

test('reads an emptied field as no amount', () => {
  expect(editAmount({ previous: '8', next: '', caret: 0, isForwardDelete: false }).value).toBe(
    null,
  );
});

test('keeps the caret between the same digits when a comma appears', () => {
  const edited = editAmount({ previous: '100', next: '1500', caret: 2, isForwardDelete: false });

  expect(edited.value).toBe(1500);
  expect(findCaret('1,500', edited.signsAfterCaret)).toBe(3);
});

test('removes the digit before a comma on backspace', () => {
  expect(
    editAmount({ previous: '1,500', next: '1500', caret: 1, isForwardDelete: false }).value,
  ).toBe(500);
});

test('removes the digit after a comma on delete', () => {
  expect(
    editAmount({ previous: '1,500', next: '1500', caret: 1, isForwardDelete: true }).value,
  ).toBe(100);
});

test('stops at twelve digits so the amount stays exact', () => {
  const next = '1234567890123456789';

  expect(editAmount({ previous: '', next, caret: next.length, isForwardDelete: false }).value).toBe(
    123456789012,
  );
});

function type(previous: string, next: string, caret = next.length) {
  return editAmount({ previous, next, caret, isForwardDelete: false, hasTenths: true });
}

test('keeps a point that is still being typed', () => {
  expect(type('1', '1.')).toEqual({ value: 1, ending: '.', signsAfterCaret: 0 });
  expect(type('1.', '1.0')).toEqual({ value: 1, ending: '.0', signsAfterCaret: 0 });
  expect(type('1.', '1.2')).toEqual({ value: 1.2, ending: '', signsAfterCaret: 0 });
  expect(type('', '.')).toEqual({ value: 0, ending: '.', signsAfterCaret: 0 });
});

test('keeps one decimal and no second point', () => {
  expect(type('1.2', '1.25').value).toBe(1.2);
  expect(type('1.0', '1.05')).toMatchObject({ value: 1, ending: '.0' });
  expect(type('1.2', '1.2.').value).toBe(1.2);
});

test.each([
  ['0', '0,'],
  ['0', '0٫'],
])('reads a comma typed after %s as a point', (previous, next) => {
  expect(type(previous, next)).toMatchObject({ value: 0, ending: '.' });
});

test('reads the commas of a pasted amount as thousands', () => {
  expect(type('', '1,234.5').value).toBe(1234.5);
});

test('leaves out a point where only whole amounts fit', () => {
  expect(editAmount({ previous: '1', next: '1.', caret: 2, isForwardDelete: false })).toMatchObject(
    { value: 1, ending: '' },
  );
});
