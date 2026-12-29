import { formatDollars } from '@swift-wing/shared';
import type { SignalFacts } from '@swift-wing/shared';
import { describeMoment } from '../describe-time.ts';
import type { Moments } from '../describe-time.ts';
import { formatFullDay } from '../format-day.ts';

export type Fact = { name: string; value: string; link?: string };

type Facts<Kind extends SignalFacts['kind']> = Extract<SignalFacts, { kind: Kind }>;

function nameWebsite(link: string) {
  return new URL(link).hostname.replace(/^www\./, '');
}

function describeJob({ link, place, publishedOn }: Facts<'job_posted'>): Fact[] {
  return [
    ...(place === '' ? [] : [{ name: 'Place', value: place }]),
    { name: 'Published', value: formatFullDay(publishedOn) },
    { name: 'Job post', value: nameWebsite(link), link },
  ];
}

function describeRound(facts: Facts<'funding_raised'>): Fact[] {
  const { amount, announcedOn, investors, link } = facts;
  return [
    { name: 'Amount', value: amount === null ? 'Amount not known' : formatDollars(amount) },
    { name: 'Announced', value: formatFullDay(announcedOn) },
    ...(investors.length === 0 ? [] : [{ name: 'Investors', value: investors.join(', ') }]),
    ...(link === null ? [] : [{ name: 'Article', value: nameWebsite(link), link }]),
  ];
}

export function describeFacts(facts: SignalFacts, moments: Moments): Fact[] {
  switch (facts.kind) {
    case 'job_posted':
      return describeJob(facts);
    case 'funding_raised':
      return describeRound(facts);
    case 'meeting':
      return [{ name: 'Meeting starts', value: describeMoment(facts.startsAt, moments) }];
    default:
      return [];
  }
}
