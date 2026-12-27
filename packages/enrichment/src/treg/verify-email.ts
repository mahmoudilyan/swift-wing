import { z } from 'zod';
import type { CallReader, Verification } from './outcomes.ts';

type EmailCheck = {
  endpointId: string;
  priceMicros: number;
  parameters: Readonly<Record<string, string>>;
  keySuffix: string;
};

const answerSchema = z.object({ result: z.string() });
const verifications: ReadonlyMap<string, Verification> = new Map([
  ['valid', 'verified'],
  ['ok', 'verified'],
  ['invalid', 'unverified'],
  ['disposable', 'unverified'],
  ['catch_all', 'unverified'],
  ['unknown', 'no_status'],
  ['unverified', 'no_status'],
]);

export const mainEmailCheck: EmailCheck = {
  endpointId: 'millionphones.people.email.verify',
  priceMicros: 750,
  parameters: {},
  keySuffix: '',
};
export const spareEmailCheck: EmailCheck = {
  endpointId: 'millionverifier.people.email.verify',
  priceMicros: 1780,
  parameters: { timeout: '20' },
  keySuffix: '-spare',
};

export const emailCheckReader: CallReader<Verification> = {
  isFree: false,
  missStatuses: [],
  throttleStatuses: [],
  read: (body) => {
    const result = answerSchema.safeParse(body);
    const value = verifications.get(result.data?.result.toLowerCase() ?? '');
    return value === undefined ? { kind: 'unreadable' } : { kind: 'found', value };
  },
};
