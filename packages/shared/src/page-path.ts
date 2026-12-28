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

function splitPath(address: string) {
  const [path = '', ...query] = (address.split('#', 1)[0] ?? '').split('?');
  return {
    path: decode(path).replaceAll(controlCharacters, '').normalize('NFC'),
    query: query.join('?'),
  };
}

export function cleanPagePath(address: string) {
  const { path, query } = splitPath(address);
  const campaign = [...new URLSearchParams(query)].filter(
    ([name, value]) => campaignName.test(name) && !value.includes('@'),
  );
  return campaign.length === 0 ? path : `${path}?${new URLSearchParams(campaign).toString()}`;
}

export function readPageKey(address: string) {
  const path = splitPath(address)
    .path.toLowerCase()
    .replaceAll(/\/{2,}/g, '/');
  const rest = path.replace(languagePart, '').replace(/\/$/, '');
  return rest === '' ? '/' : rest;
}

export function isPrivatePage(address: string) {
  return privateWords.test(splitPath(address).path.toLowerCase());
}

export function isPageBelow(address: string, parent: string) {
  const key = readPageKey(address);
  return key === parent || key.startsWith(`${parent}/`);
}
