export function readLoggedAddress(address: string) {
  const [path = ''] = address.split('?');
  return /^\/connect\//i.test(path) ? path : address;
}
