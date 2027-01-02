import { nameCountry } from '@swift-wing/shared';
import type { Estimate, LeftOutGroup, LeftOutReason } from '@swift-wing/shared';
import type { AudienceForm } from './use-audience-form.ts';

export type Reach = { country: string | null };

type CountedForm = Pick<AudienceForm, 'closedLine'> & {
  counting: Pick<AudienceForm['counting'], 'estimate' | 'hasAnswer'>;
  values: Pick<AudienceForm['values'], 'companyCountries' | 'listId' | 'platforms'>;
};

const solvedReasons: readonly LeftOutReason[] = ['not_confirmed', 'same_person'];

function findWithEveryTick(
  platforms: Estimate['platforms'],
  chosen: CountedForm['values']['platforms'],
) {
  const wanted = chosen.flatMap(
    (name) => platforms.find(({ platform }) => platform === name) ?? [],
  );
  return wanted.find(({ platform }) => platform === 'meta') ?? wanted[0];
}

function findCountry(groups: readonly LeftOutGroup[]) {
  const leads = new Map<string | null, number>();
  for (const { count, country } of groups) {
    leads.set(country, (leads.get(country) ?? 0) + count);
  }
  const most = Math.max(...leads.values());
  return [...leads].find(([, count]) => count === most)?.[0] ?? null;
}

function countLeftOut({ platforms }: Estimate, { values }: CountedForm) {
  const leftOut = findWithEveryTick(platforms, values.platforms)?.leftOut ?? [];
  const groups = leftOut.filter(({ reason }) => !solvedReasons.includes(reason));
  return {
    country: findCountry(groups),
    leads: groups.reduce((total, { count }) => total + count, 0),
  };
}

function isAnswered({ values: { companyCountries, listId, platforms } }: CountedForm) {
  return listId !== null && platforms.length > 0 && companyCountries?.length !== 0;
}

export function findReach(form: CountedForm): Reach | undefined {
  const { estimate, hasAnswer } = form.counting;
  const isClosed = form.closedLine !== undefined;
  if (!isAnswered(form) || !hasAnswer || estimate?.leadCount === 0) {
    return undefined;
  }
  if (estimate === undefined) {
    return isClosed ? { country: null } : undefined;
  }
  const { country, leads } = countLeftOut(estimate, form);
  if (isClosed) {
    return { country: leads === estimate.leadCount ? country : null };
  }
  return leads * 2 > estimate.leadCount ? { country } : undefined;
}

const withArticle =
  /^(?!Heard|South Georgia)(?:Bahamas|Comoros|European Union|Gambia|Isle of Man|Maldives|Netherlands|Philippines|Seychelles|United .+|.*(?:Islands|Republic.*|Territor.+))$/u;

function placeIn(country: string) {
  const name = nameCountry(country);
  return withArticle.test(name) ? `in the ${name}` : `in ${name}`;
}

export function describeReachAd(country: string | null) {
  const place = country === null ? '' : ` ${placeIn(country)}`;
  return `Make an ad in Meta for people${place} who run a business or a page, and say in the ad what kind of business it is for.`;
}

export function listReachSteps(country: string | null) {
  return [
    country === null
      ? 'In Meta Ads Manager, choose the country where the ad is shown.'
      : `In Meta Ads Manager, choose where the ad is shown: ${placeIn(country)}.`,
    'Suggest business owners and page admins as the audience.',
    'Say in the ad who it is for, for example "An app for stores on Zid".',
    'Use no logo of another company, such as Zid, and ask that company before you use its name.',
    'Put your own company and contact details in the ad.',
    'Later, advertise again to people who reacted to the ad or to your page on Meta.',
  ];
}

export const reachNotes = [
  'Meta decides which suggestions exist in a country. Such ads also reach other people.',
  'Ads to visitors of a website need their consent first where people have to agree to ads, and also where nobody can be sent for now.',
] as const;
