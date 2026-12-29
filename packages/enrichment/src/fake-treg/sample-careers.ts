import type { ReadCareers } from '@swift-wing/shared';
import { readSampleTitle } from './directory.ts';
import { readBytes } from './sample-person.ts';
import { sampleStores } from './sample-stores.ts';

const weekMs = 7 * 24 * 60 * 60 * 1000;
const openJobs = 3;
const domains: ReadonlySet<string> = new Set(sampleStores.map(({ domain }) => domain));

export function createSampleCareersReader(now: () => Date): ReadCareers {
  return ({ domain }) => {
    const seed = readBytes(domain).readUInt16BE(0);
    if (!domains.has(domain) || seed % 4 === 0) {
      return Promise.resolve({ state: 'no_page' });
    }
    const url = `https://${domain}/careers`;
    const week = Math.floor(now().getTime() / weekMs);
    const jobs = Array.from({ length: openJobs }, (_, index) => {
      const number = seed + week - index;
      return { title: readSampleTitle(number), link: `${url}/${String(number)}` };
    });
    return Promise.resolve({ state: 'read', url, jobs });
  };
}
