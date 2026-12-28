import type { Page } from './fetch-page.ts';

const marketHosts: readonly string[] = [
  'afternic.com',
  'atom.com',
  'bodis.com',
  'dan.com',
  'domainmarket.com',
  'godaddy.com',
  'hugedomains.com',
  'parkingcrew.net',
  'sedo.com',
  'sedoparking.com',
];
const parkedClues: readonly string[] = [
  'buy this domain',
  'domain has expired',
  'domain is for sale',
  'domain is parked',
  'domain name is for sale',
  'domain may be for sale',
  'domain parking',
  'hugedomains.com',
  'img1.wsimg.com/parking-lander',
  'parked free, courtesy of',
  'parkingcrew.net',
  'sedoparking.com',
  'window.park =',
  'هذا النطاق للبيع',
];
const challengeClues: readonly string[] = [
  '<title>just a moment...</title>',
  'cf-browser-verification',
  '_incapsula_resource',
  'px-captcha',
];

export function isParked({ text, url }: Pick<Page, 'text' | 'url'>) {
  const { hostname } = new URL(url);
  const source = text.toLowerCase();
  return (
    marketHosts.some((host) => hostname === host || hostname.endsWith(`.${host}`)) ||
    parkedClues.some((clue) => source.includes(clue))
  );
}

export function isChallenge({ text }: Pick<Page, 'text'>) {
  const source = text.toLowerCase();
  return challengeClues.some((clue) => source.includes(clue));
}
