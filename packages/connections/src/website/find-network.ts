import { detectByAddress } from './detect-technologies.ts';

const platformHosts = [
  { host: 'salla.sa', network: 'salla' },
  { host: 'zid.store', network: 'zid' },
] as const;

export function findNetwork(host: string, addresses: readonly string[]): string {
  const name = host.toLowerCase();
  const platform = platformHosts.find(
    (known) => name === known.host || name.endsWith(`.${known.host}`),
  );
  const [first = name] = addresses.toSorted();
  return platform?.network ?? detectByAddress(addresses)[0] ?? first;
}
