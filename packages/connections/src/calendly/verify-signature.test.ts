import { expect, test } from 'vitest';
import { isCalendlySignature, signCalendlyMessage } from './verify-signature.ts';

const signingKey = 'a key of one connection';
const now = new Date('2026-12-29T09:00:00Z');
const sentAt = now.getTime() / 1000;
const body = Buffer.from('{"event":"invitee.created"}');

function sign({ at = sentAt, key = signingKey, text = body } = {}) {
  return `t=${String(at)},v1=${signCalendlyMessage({ body: text, sentAt: at }, key).toString('hex')}`;
}

function check(header: string, at = now) {
  return isCalendlySignature({ header, body, signingKey, now: at });
}

test('signs the time, a dot and the untouched body as the documentation says', () => {
  const known = signCalendlyMessage({ body: Buffer.from('{}'), sentAt: 1_492_774_577 }, 'key');
  expect(known.toString('hex')).toBe(
    '55f4ffc8aaa36e49d23212388d70746481c70a70b2650900216c95232d558cd7',
  );
});

test('takes a message with the right signature', () => {
  expect(check(sign())).toBe(true);
  expect(check(sign().replace(',', ', '))).toBe(true);
});

test('refuses another key, another body and another time', () => {
  expect(check(sign({ key: 'the key of another connection' }))).toBe(false);
  expect(check(sign({ text: Buffer.from('{"event":"invitee.canceled"}') }))).toBe(false);
  expect(check(sign().replace(`t=${String(sentAt)}`, `t=${String(sentAt + 1)}`))).toBe(false);
});

test('refuses a message older than five minutes, and one from the future', () => {
  const at = (seconds: number) => new Date(now.getTime() + seconds * 1000);
  expect(check(sign(), at(300))).toBe(true);
  expect(check(sign(), at(301))).toBe(false);
  expect(check(sign(), at(-301))).toBe(false);
});

test.each(['', 't=1', 'v1=ab', `t=${String(sentAt)},v1=`, `t=x,v1=${'a'.repeat(64)}`, 'nothing'])(
  'refuses the header %j',
  (header) => {
    expect(check(header)).toBe(false);
  },
);
