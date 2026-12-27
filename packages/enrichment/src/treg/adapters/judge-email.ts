import { readDomain, readEmail } from '@swift-wing/shared';
import type { EnrichmentInputs } from '../../usable-inputs.ts';
import type { Verification } from '../outcomes.ts';
import type { AdapterAnswer } from './lookup-adapter.ts';

const privateMailboxes = new Set([
  'gmail.com',
  'googlemail.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'yahoo.com',
  'icloud.com',
  'me.com',
  'aol.com',
  'proton.me',
  'gmx.de',
  'gmx.net',
  'web.de',
]);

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
  if (email === undefined || emailDomain === undefined || privateMailboxes.has(emailDomain)) {
    return { kind: 'rejected' };
  }
  const askedDomain = readDomain(inputs.domain ?? '');
  const isElsewhere = askedDomain !== undefined && !isSameCompany(emailDomain, askedDomain);
  return verification !== 'verified' && isElsewhere
    ? { kind: 'rejected' }
    : { kind: 'found', value: email, verification };
}
