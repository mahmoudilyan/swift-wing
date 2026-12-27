import type { AdapterAnswer } from './lookup-adapter.ts';

export function readPhone(value: string) {
  const compact = value.replace(/[^\d+]/g, '').replace(/(?!^)\+/g, '');
  const phone = compact.replace(/^00/, '+');
  return /^\+?\d{8,15}$/.test(phone) ? phone : undefined;
}

export function judgePhone(value: string): AdapterAnswer {
  const phone = readPhone(value);
  return phone === undefined
    ? { kind: 'rejected' }
    : { kind: 'found', value: phone, verification: 'no_status' };
}
