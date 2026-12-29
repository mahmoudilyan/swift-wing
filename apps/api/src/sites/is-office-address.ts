import { BlockList, isIP } from 'node:net';

const withPort = /^(\d+(?:\.\d+){3}):\d+$/;

function readFamily(address: string) {
  return isIP(address) === 6 ? 'ipv6' : 'ipv4';
}

export function readAddresses(header: string) {
  return header
    .split(',')
    .map((text) =>
      text
        .trim()
        .replace(withPort, '$1')
        .replace(/^\[(.*)\]$/, '$1'),
    )
    .filter((text) => isIP(text) !== 0);
}

export function isOfficeAddress(header: string, officeAddresses: readonly string[]) {
  const office = new BlockList();
  for (const text of officeAddresses) {
    const [network = '', prefix] = text.split('/');
    const family = readFamily(network);
    if (prefix === undefined) {
      office.addAddress(network, family);
    } else {
      office.addSubnet(network, Number(prefix), family);
    }
  }
  return readAddresses(header).some((address) => office.check(address, readFamily(address)));
}
