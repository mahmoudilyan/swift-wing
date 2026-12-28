import { lookup as lookUpHost } from 'node:dns/promises';
import type { LookupAddress } from 'node:dns';
import { once } from 'node:events';
import type { LookupFunction } from 'node:net';

export type FindAddresses = (host: string) => Promise<readonly LookupAddress[]>;

export const findAllAddresses: FindAddresses = (host) => lookUpHost(host, { all: true });

export function pinTo(addresses: readonly LookupAddress[]): LookupFunction {
  const [first] = addresses;
  return (_host, { all }, answer) => {
    if (all) {
      answer(null, [...addresses]);
    } else {
      answer(null, first?.address ?? '', first?.family);
    }
  };
}

export async function failWhenAborted(signal: AbortSignal): Promise<never> {
  signal.throwIfAborted();
  await once(signal, 'abort');
  throw new Error('The time to answer is over');
}
