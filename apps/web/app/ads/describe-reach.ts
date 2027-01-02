import { nameCountry } from '@swift-wing/shared';
import type { Estimate, LeftOutGroup, LeftOutReason } from '@swift-wing/shared';
import type { AudienceForm } from './use-audience-form.ts';

export type Reach = { country: string | null };

type CountedForm = Pick<AudienceForm, 'closedLine'> & {
  counting: Pick<AudienceForm['counting'], 'estimate' | 'isCounting'>;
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

function findLeftOut({ leadCount, platforms }: Estimate, { values }: CountedForm) {
  const leftOut = findWithEveryTick(platforms, values.platforms)?.leftOut ?? [];
  const groups = leftOut.filter(({ reason }) => !solvedReasons.includes(reason));
  const leads = groups.reduce((total, { count }) => total + count, 0);
  return leads * 2 > leadCount ? { country: findCountry(groups) } : undefined;
}

function isAnswered({ values: { companyCountries, listId, platforms } }: CountedForm) {
  return listId !== null && platforms.length > 0 && companyCountries?.length !== 0;
}

export function findReach(form: CountedForm): Reach | undefined {
  const { estimate, isCounting } = form.counting;
  if (!isAnswered(form) || (estimate === undefined && isCounting)) {
    return undefined;
  }
  if (form.closedLine !== undefined) {
    return estimate?.leadCount === 0 ? undefined : { country: null };
  }
  return estimate && findLeftOut(estimate, form);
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
    'Use no logo of another company, and ask that company before you use its name.',
    'Put your own company and contact details in the ad.',
    'Later, advertise again to people who reacted to the ad or to your page on Meta.',
  ];
}

export const reachNotes = [
  'Meta decides which suggestions exist in a country. Such ads also reach other people.',
  'Ads to visitors of a website need their consent first where the rule asks for an agreement.',
] as const;
