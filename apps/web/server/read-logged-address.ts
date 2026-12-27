export function readLoggedAddress(address: string) {
  return address.split('?', 1).join('');
}
