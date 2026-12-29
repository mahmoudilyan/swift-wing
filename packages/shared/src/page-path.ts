const languages = 'ar|de|en|es|fa|fr|he|hi|ja|ko|nl|pl|pt|ru|sv|tr|ur|zh';
const languagePart = new RegExp(`^/(?:${languages})(?:[-_][a-z]{2,4})?(?=/|$)`);
const privateWords =
  /checkout|password|passwd|payment|login|(?:^|[^a-z])(?:carts?|baskets?|(?:my)?accounts?|admin(?:istrator)?|log[-_]in|sign[-_]?in)(?![a-z])/;
const controlCharacters = /\p{Cc}/gu;
const campaignName = /^utm_[a-z_]{1,20}$/;

function decode(text: string) {
  try {
    return decodeURI(text);
  } catch {
    return text;
  }
}

function readPath(address: string) {
  return decode(address.split(/[?#]/, 1).join(''))
    .replaceAll(controlCharacters, '')
    .normalize('NFC');
}

const idPart = /[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}/i;

function holdsEmail(part: string) {
  const text = part.replaceAll('%40', '@');
  const at = text.lastIndexOf('@');
  return at > 0 && text.includes('.', at + 2);
}

function isOfOnePerson(part: string) {
  const isToken = (part.match(/[a-z\d]{20,}/gi) ?? []).some(
    (run) => /\d/.test(run) && /[a-z]/i.test(run),
  );
  return isToken || idPart.test(part) || holdsEmail(part);
}

export function hidePersonalParts(address: string) {
  const [path = ''] = address.split(/[?#]/, 1);
  const shown = path.split('/').map((part) => (isOfOnePerson(part) ? '…' : part));
  return `${shown.join('/')}${address.slice(path.length)}`;
}

export function cleanPagePath(address: string) {
  const path = readPath(address);
  const [, ...query] = address.split('#', 1).join('').split('?');
  const campaign = [...new URLSearchParams(query.join('?'))].filter(
    ([name, value]) => campaignName.test(name) && !value.includes('@'),
  );
  return campaign.length === 0 ? path : `${path}?${new URLSearchParams(campaign).toString()}`;
}

export function readPageKey(address: string) {
  const path = readPath(address)
    .toLowerCase()
    .replaceAll(/\/{2,}/g, '/');
  const rest = path.replace(languagePart, '').replace(/\/$/, '');
  return rest === '' ? '/' : rest;
}

export function isPrivatePage(address: string) {
  return privateWords.test(readPath(address).toLowerCase());
}

export function isPageBelow(address: string, parent: string) {
  const key = readPageKey(address);
  return key === parent || key.startsWith(`${parent}/`);
}
