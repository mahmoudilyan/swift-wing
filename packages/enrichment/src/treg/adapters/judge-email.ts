import { readDomain, readEmail } from '@swift-wing/shared';
import type { EnrichmentInputs } from '../../usable-inputs.ts';
import type { Verification } from '../outcomes.ts';
import type { AdapterAnswer } from './lookup-adapter.ts';

const privateMailboxes = new Set([
  'gmail.com',
  'googlemail.com',
  'icloud.com',
  'me.com',
  'mac.com',
  'msn.com',
  'aol.com',
  'mail.com',
  'proton.me',
  'protonmail.com',
  'pm.me',
  'ymail.com',
  'rocketmail.com',
  'web.de',
]);

const privateProviders = /^(?:gmx|hotmail|live|outlook|yahoo)\.[a-z.]{2,6}$/;

export function isPrivateMailbox(email: string) {
  const domain = email.split('@').at(-1) ?? '';
  return privateMailboxes.has(domain) || privateProviders.test(domain);
}

function isSameCompany(left: string, right: string) {
  return left === right || left.endsWith(`.${right}`) || right.endsWith(`.${left}`);
}

export function judgeEmail(
  value: string,
  verification: Verification,
  inputs: EnrichmentInputs,
): AdapterAnswer {
  const email = readEmail(value);
  const emailDomain = email?.split('@').at(-1);
  if (email === undefined || emailDomain === undefined || isPrivateMailbox(email)) {
    return { kind: 'rejected' };
  }
  const askedDomain = readDomain(inputs.domain ?? '');
  const isElsewhere = askedDomain !== undefined && !isSameCompany(emailDomain, askedDomain);
  return verification !== 'verified' && isElsewhere
    ? { kind: 'rejected' }
    : { kind: 'found', value: email, verification };
}
