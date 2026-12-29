import {
  describeHit,
  findTechnologyName,
  formatCredits,
  lookupOutputs,
  signalPriceMicros,
  toMicros,
} from '@swift-wing/shared';
import type { LookupOutput, SignalFacts, SignalKind, SignalPreview } from '@swift-wing/shared';
import { formatCount, formatNumber } from '../format-count.ts';

type Words = { title: string; text: string };
type ShutOut = NonNullable<SignalPreview['shutOut']>;

function countCompanies(count: number) {
  return `${formatNumber(count)} ${count === 1 ? 'company' : 'companies'}`;
}

function describeSeen({ seen }: SignalPreview, kind: SignalKind): string {
  if (kind === 'technology_changed') {
    return seen.checked === 0
      ? 'No website in this list was compared yet. It takes two checks to see a change.'
      : `${countCompanies(seen.checked)} checked, and none of them fits every rule.`;
  }
  if (seen.visits === 0) {
    return 'No visit has come in yet. It counts from the first one.';
  }
  return seen.companies === 0
    ? `${formatCount(seen.visits, 'visit')}, and no company is known for any of them. A visit gets its company from a form somebody sends, or from the email your website names them with.`
    : `${formatCount(seen.visits, 'visit')}, ${countCompanies(seen.companies)} named, and none of them fits every rule.`;
}

export function describeOften(preview: SignalPreview, kind: SignalKind): Words {
  const { companyCount, days, leftOutCount } = preview;
  const left =
    leftOutCount === 0
      ? ''
      : ` ${formatNumber(leftOutCount)} more ${leftOutCount === 1 ? 'was' : 'were'} left out.`;
  if (companyCount === 0) {
    return {
      title: `Nobody in ${String(days)} days`,
      text: `${describeSeen(preview, kind)}${left}`,
    };
  }
  return {
    title: `${countCompanies(companyCount)} in ${String(days)} days`,
    text: `That is how often it would have come in had it been on.${left}`,
  };
}

const starts: Partial<Record<SignalKind, Words>> = {
  job_posted: {
    title: 'It starts with the next job post',
    text: 'Posts from before you start tracking never count.',
  },
  funding_raised: {
    title: 'It starts with the next round',
    text: 'How often a company in this list raised money before is not known.',
  },
  meeting: {
    title: 'It starts with the next meeting',
    text: 'Meetings from before you start tracking never count.',
  },
};

export function describeStart(kind: SignalKind) {
  return starts[kind];
}

const pricedThings: Partial<Record<SignalKind, string>> = {
  job_posted: 'Each job post',
  funding_raised: 'Each round',
};

export function describePrices(kind: SignalKind, creditsPerMonth: number | null) {
  const priceMicros = signalPriceMicros[kind];
  if (priceMicros === 0) {
    return [];
  }
  return [
    { name: pricedThings[kind] ?? 'Each signal', value: formatCredits(priceMicros) },
    ...(creditsPerMonth === null
      ? []
      : [{ name: 'Stops each month at', value: formatCredits(toMicros(creditsPerMonth)) }]),
  ];
}

export function describeExample(facts: SignalFacts) {
  switch (facts.kind) {
    case 'page_viewed':
      return `${facts.path}, ${formatCount(facts.times, 'visit')}`;
    case 'form_sent':
      return facts.path;
    default:
      return describeHit(facts);
  }
}

export type Advice = Words & { button: string };

function describeTimes({ companyCount, most, mostBy, relaxed }: ShutOut, times: number): Advice {
  const { settings } = relaxed;
  const fewer = settings.kind === 'page_viewed' ? settings.times : 1;
  const visits = formatCount(fewer, 'visit');
  const by = mostBy === null ? '' : `, by ${mostBy}`;
  const record = most === null ? '' : `The most from one company was ${formatNumber(most)}${by}. `;
  return {
    title: `${formatCount(times, 'visit')} ${times === 1 ? 'leaves' : 'leave'} nobody`,
    text: `${record}With ${visits}, ${describeFit(companyCount)}`,
    button: `Use ${visits}`,
  };
}

function describeFit(count: number) {
  return `${countCompanies(count)} ${count === 1 ? 'fits' : 'fit'}.`;
}

function describeTools({ companyCount, relaxed }: ShutOut): Advice {
  const { settings } = relaxed;
  const slugs = settings.kind === 'technology_changed' ? settings.technologies : [];
  const tools =
    slugs.length === 1
      ? slugs.map(findTechnologyName).join('')
      : `${formatNumber(slugs.length)} tools`;
  return {
    title: 'These tools leave nobody',
    text: `Watching ${tools}, ${describeFit(companyCount)}`,
    button: `Watch ${tools}`,
  };
}

export function describeAdvice(shutOut: ShutOut, times: number | null): Advice {
  const fit = describeFit(shutOut.companyCount);
  switch (shutOut.rule) {
    case 'times':
      return describeTimes(shutOut, times ?? 1);
    case 'page':
      return {
        title: 'This page leaves nobody',
        text: `With any page, ${fit}`,
        button: 'Use any page',
      };
    case 'technologies':
      return describeTools(shutOut);
    case 'change':
      return {
        title: 'This change leaves nobody',
        text: `Counting starts and stops, ${fit}`,
        button: 'Count starts and stops',
      };
    case 'left_out':
      return {
        title: 'The lists you leave out leave nobody',
        text: `Without them, ${fit}`,
        button: 'Leave out no list',
      };
  }
}

const lookupWords: Record<LookupOutput, string> = {
  work_email: 'work email',
  phone_number: 'phone',
  company_domain: 'website',
  job_title: 'job title',
};

export function listCosts({ cost }: SignalPreview) {
  const lines = lookupOutputs.flatMap((wanted) =>
    cost.lines.filter(({ output }) => output === wanted),
  );
  const describeMost = (micros: number, isExact: boolean) =>
    micros === 0 ? 'No credits' : `${isExact ? '' : 'Up to '}${formatCredits(micros, 'most')}`;
  return {
    lines: lines.map(({ count, isExact, micros, output }) => ({
      name:
        count === 0
          ? `Every ${lookupWords[output]} is there already`
          : `Finding up to ${formatCount(count, lookupWords[output])}`,
      value: describeMost(micros, isExact),
    })),
    total: describeMost(
      cost.totalMicros,
      lines.every(({ isExact }) => isExact),
    ),
  };
}
