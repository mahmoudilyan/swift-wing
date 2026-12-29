import {
  dayMs,
  findMostViews,
  findVisitWindows,
  matchesChange,
  matchesPath,
  maximumWatchedTechnologies,
  replayHolds,
  technologySlugs,
} from '@swift-wing/shared';
import type {
  Happening,
  PreviewSignal,
  SignalFacts,
  SignalHoldReason,
  SignalPreview,
  SignalSettings,
} from '@swift-wing/shared';
import type { SiteEvent } from './finished-visits.ts';
import type { CompanyLead } from './signal-leads.ts';

type SettingsOf<Kind extends SignalSettings['kind']> = Extract<SignalSettings, { kind: Kind }>;
type ShutOut = NonNullable<SignalPreview['shutOut']>;

export type SignalRules = Pick<
  PreviewSignal,
  'leaveOutSheetIds' | 'mostPerDay' | 'restDays' | 'settings'
>;
export type NamedCompany = { domain: string; name: string; events: SiteEvent[] };
export type ToolChange = {
  domain: string;
  technology: string;
  change: 'started' | 'stopped';
  happenedAt: Date;
};
export type SignalPast = {
  companies: readonly NamedCompany[];
  changes: readonly ToolChange[];
  leftOut: ReadonlySet<string>;
  isOwnCompany: (domain: string) => boolean;
  isDoNotContact: (lead: CompanyLead) => boolean;
};

type Occurrence = { happenedAt: Date; facts: SignalFacts; lead: CompanyLead };
type Replayed = Occurrence & Happening & { hold: SignalHoldReason | null };
export type ReplayedCompany = { domain: string; wentIn: Replayed[]; heldBack: Replayed[] };

function findVisitorPerson(events: readonly SiteEvent[], visitorId: string | undefined) {
  const named = events.findLast((event) => event.visitorId === visitorId && event.email !== null);
  return named === undefined ? null : { name: named.personName, email: named.email };
}

function listViews({ events }: NamedCompany) {
  return events
    .filter(({ kind }) => kind === 'page')
    .map(({ occurredAt, path, title, visitorId }) => ({
      ...{ at: occurredAt, visitorId },
      path: path ?? '/',
      title: title ?? '',
    }));
}

function findPageViews(company: NamedCompany, rule: SettingsOf<'page_viewed'>): Occurrence[] {
  const { domain, events, name } = company;
  const views = listViews(company);
  return findVisitWindows(views, rule).map(({ facts, happenedAt, startedAt }) => {
    const until = startedAt.getTime() + rule.withinDays * dayMs;
    const counted = views.filter(
      ({ at, path }) =>
        at >= startedAt && at.getTime() < until && matchesPath(path, rule.pathContains),
    );
    const [most = []] = [...Map.groupBy(counted, ({ visitorId }) => visitorId).values()].toSorted(
      (left, right) => right.length - left.length,
    );
    const person = findVisitorPerson(events, most[0]?.visitorId);
    return { happenedAt, facts, lead: { company: { domain, name }, person } };
  });
}

function findForms(
  { domain, events }: NamedCompany,
  { pathContains }: SettingsOf<'form_sent'>,
): Occurrence[] {
  return events
    .filter(({ kind, path }) => kind === 'form' && matchesPath(path ?? '/', pathContains))
    .map(({ companyName, email, occurredAt, path, personName }) => ({
      happenedAt: occurredAt,
      facts: { kind: 'form_sent', path: path ?? '/' },
      lead: {
        company: { domain, name: companyName ?? '' },
        person: { name: personName, email },
      },
    }));
}

function findChanges(
  changes: readonly ToolChange[],
  settings: SettingsOf<'technology_changed'>,
): Occurrence[] {
  return changes
    .filter((happened) => matchesChange(settings, happened))
    .map(({ change, domain, happenedAt, technology }) => ({
      happenedAt,
      facts: { kind: 'technology_changed', technology, change },
      lead: { company: { domain, name: '' }, person: null },
    }));
}

function findOccurrences(
  { changes, companies }: SignalPast,
  settings: SignalSettings,
): Occurrence[] {
  switch (settings.kind) {
    case 'page_viewed':
      return companies.flatMap((company) => findPageViews(company, settings));
    case 'form_sent':
      return companies.flatMap((company) => findForms(company, settings));
    case 'technology_changed':
      return findChanges(changes, settings);
    case 'job_posted':
    case 'funding_raised':
    case 'meeting':
      return [];
  }
}

export function replaySignal(past: SignalPast, rules: SignalRules): ReplayedCompany[] {
  const { isDoNotContact, isOwnCompany, leftOut } = past;
  const isLeavingOut = rules.leaveOutSheetIds.length > 0;
  const replayed = replayHolds(
    findOccurrences(past, rules.settings).map((occurrence) => {
      const { domain } = occurrence.lead.company;
      return {
        ...occurrence,
        companyDomain: domain,
        isOwnCompany: isOwnCompany(domain),
        isDoNotContact: isDoNotContact(occurrence.lead),
        isLeftOut: isLeavingOut && leftOut.has(domain),
      };
    }),
    rules,
  );
  return [...Map.groupBy(replayed, ({ companyDomain }) => companyDomain)].map(
    ([domain, items]) => ({
      domain,
      wentIn: items.filter(({ hold }) => hold === null),
      heldBack: items.filter(({ hold }) => hold !== null),
    }),
  );
}

export function countWentIn(companies: readonly ReplayedCompany[]) {
  return companies.filter(({ wentIn }) => wentIn.length > 0).length;
}

type Attempt = Pick<ShutOut, 'rule'> &
  Partial<Pick<ShutOut, 'most' | 'mostBy'>> & {
    change: Partial<Pick<SignalRules, 'leaveOutSheetIds' | 'settings'>>;
  };

function relaxPages(past: SignalPast, settings: SettingsOf<'page_viewed'>): Attempt[] {
  const seen = past.companies
    .map((company) => ({
      name: company.name || company.domain,
      views: findMostViews(listViews(company), settings),
    }))
    .toSorted((left, right) => right.views - left.views);
  const [first] = seen;
  const record = { most: first?.views ?? 0, mostBy: first?.name ?? null };
  const fewer = [...new Set(seen.map(({ views }) => views))].filter(
    (views) => views > 0 && views < settings.times,
  );
  return [
    ...fewer.map((times): Attempt => ({
      rule: 'times',
      ...record,
      change: { settings: { ...settings, times } },
    })),
    ...relaxPath(settings),
  ];
}

function relaxPath(settings: SettingsOf<'form_sent' | 'page_viewed'>): Attempt[] {
  return settings.pathContains === ''
    ? []
    : [{ rule: 'page', change: { settings: { ...settings, pathContains: '' } } }];
}

function relaxTools(
  { changes }: SignalPast,
  settings: SettingsOf<'technology_changed'>,
): Attempt[] {
  const technologies = technologySlugs
    .filter((slug) =>
      changes.some((happened) =>
        matchesChange({ change: settings.change, technologies: [slug] }, happened),
      ),
    )
    .slice(0, maximumWatchedTechnologies);
  const others: Attempt[] =
    technologies.length === 0
      ? []
      : [{ rule: 'technologies', change: { settings: { ...settings, technologies } } }];
  return settings.change === 'any'
    ? others
    : [...others, { rule: 'change', change: { settings: { ...settings, change: 'any' } } }];
}

function listAttempts(past: SignalPast, { leaveOutSheetIds, settings }: SignalRules): Attempt[] {
  const lists: Attempt[] =
    leaveOutSheetIds.length === 0 ? [] : [{ rule: 'left_out', change: { leaveOutSheetIds: [] } }];
  switch (settings.kind) {
    case 'page_viewed':
      return [...relaxPages(past, settings), ...lists];
    case 'form_sent':
      return [...relaxPath(settings), ...lists];
    case 'technology_changed':
      return [...relaxTools(past, settings), ...lists];
    case 'job_posted':
    case 'funding_raised':
    case 'meeting':
      return lists;
  }
}

export function findShutOut(past: SignalPast, rules: SignalRules): SignalPreview['shutOut'] {
  for (const { change, most = null, mostBy = null, rule } of listAttempts(past, rules)) {
    const { leaveOutSheetIds, settings } = { ...rules, ...change };
    const companyCount = countWentIn(replaySignal(past, { ...rules, leaveOutSheetIds, settings }));
    if (companyCount > 0) {
      return { rule, most, mostBy, companyCount, relaxed: { settings, leaveOutSheetIds } };
    }
  }
  return null;
}
