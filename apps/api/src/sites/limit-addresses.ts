import { isIP } from 'node:net';
import { isPublicAddress } from '@swift-wing/connections';
import { readAddresses } from './is-office-address.ts';

type Events = { siteId: string; visitorAddresses: string; events: number; at: Date };

const minuteMs = 60_000;
const eventsPerMinute = 300;
const mostKnown = 50_000;

const mappedAddress = /^::ffff:(?=\d+\.)/i;

function readNetwork(address: string) {
  if (isIP(address) !== 6) {
    return address;
  }
  const [start = [], end = []] = address
    .split('::')
    .map((part) => part.split(':').filter((group) => group !== ''));
  const zeros = Array<string>(Math.max(0, 8 - start.length - end.length)).fill('0');
  return [...start, ...zeros, ...end]
    .slice(0, 4)
    .map((group) => Number.parseInt(group, 16))
    .join(':');
}

export function createAddressLimit() {
  const counts = new Map<string, number>();
  let minute = 0;

  return ({ at, events, siteId, visitorAddresses }: Events) => {
    const address = readAddresses(visitorAddresses)
      .map((text) => text.replace(mappedAddress, ''))
      .findLast(isPublicAddress);
    if (address === undefined) {
      return true;
    }
    const current = Math.floor(at.getTime() / minuteMs);
    if (current !== minute) {
      minute = current;
      counts.clear();
    }
    const key = `${siteId} ${readNetwork(address)}`;
    const count = (counts.get(key) ?? 0) + events;
    if (counts.has(key) || counts.size < mostKnown) {
      counts.set(key, count);
    }
    return count <= eventsPerMinute;
  };
}
