import { readPageKey } from './page-path.ts';
import type { SignalFacts, SignalHoldReason, SignalSettings } from './tracked-signal.ts';

type Pages = Extract<SignalSettings, { kind: 'page_viewed' }>;
type Tools = Extract<SignalSettings, { kind: 'technology_changed' }>;
export type PageRule = Pick<Pages, 'pathContains' | 'times' | 'withinDays'>;

export type PageView = { visitorId: string; path: string; title: string; at: Date };
export type VisitWindow = {
  startedAt: Date;
  happenedAt: Date;
  facts: Extract<SignalFacts, { kind: 'page_viewed' }>;
};

export type HoldFacts = {
  isOwnCompany: boolean;
  isDoNotContact: boolean;
  isLeftOut: boolean;
  isCustomer: boolean | null;
  lastActedAt: Date | null;
  actedToday: number;
  happenedAt: Date;
};
export type HoldRules = { restDays: number; mostPerDay: number };

export type Happening = {
  companyDomain: string;
  happenedAt: Date;
  isOwnCompany: boolean;
  isDoNotContact: boolean;
  isLeftOut: boolean;
};

export const dayMs = 24 * 60 * 60 * 1000;
const samePageMs = 30_000;

function readPart(pathContains: string) {
  const path = pathContains.trim().replace(/^[a-z]+:\/\/[^/]*/i, '');
  return path === '' ? '' : readPageKey(path);
}

export function matchesPath(path: string, pathContains: string) {
  return readPageKey(path).includes(readPart(pathContains));
}

export function matchesChange(
  { change, technologies }: Pick<Tools, 'change' | 'technologies'>,
  happened: { change: 'started' | 'stopped'; technology: string },
) {
  return (
    (change === 'any' || change === happened.change) &&
    technologies.some((slug) => slug === happened.technology)
  );
}

function byTime(left: { at: Date }, right: { at: Date }) {
  return left.at.getTime() - right.at.getTime();
}

export function countOnce<View extends PageView>(views: readonly View[]) {
  const lastSeen = new Map<string, number>();
  return views.toSorted(byTime).filter(({ at, path, visitorId }) => {
    const page = `${visitorId} ${readPageKey(path)}`;
    const before = lastSeen.get(page);
    const isRepeated = before !== undefined && at.getTime() - before < samePageMs;
    if (!isRepeated) {
      lastSeen.set(page, at.getTime());
    }
    return !isRepeated;
  });
}

function chooseMainPage(views: readonly PageView[]) {
  const pages = [...Map.groupBy(views, ({ path }) => readPageKey(path)).values()];
  const [most = []] = pages.toSorted((left, right) => right.length - left.length);
  const { path = '/', title = '' } = most.at(-1) ?? {};
  return { path, title, pages: pages.length };
}

function describeWindow(views: readonly PageView[], reachedAt: Date, rule: PageRule) {
  const [first] = views;
  return first === undefined
    ? []
    : [
        {
          startedAt: first.at,
          happenedAt: reachedAt,
          facts: {
            kind: 'page_viewed' as const,
            ...chooseMainPage(views),
            times: views.length,
            withinDays: rule.withinDays,
          },
        },
      ];
}

export function findVisitWindows(
  views: readonly PageView[],
  rule: PageRule,
  after?: Date,
): VisitWindow[] {
  const lengthMs = rule.withinDays * dayMs;
  const counted = countOnce(views).filter(
    ({ at, path }) =>
      (after === undefined || at.getTime() >= after.getTime()) &&
      matchesPath(path, rule.pathContains),
  );
  const windows: VisitWindow[] = [];
  let start = 0;
  while (start + rule.times <= counted.length) {
    const from = counted[start]?.at.getTime() ?? 0;
    const reached = counted[start + rule.times - 1];
    if (reached === undefined || reached.at.getTime() - from >= lengthMs) {
      start += 1;
      continue;
    }
    const inWindow = counted.slice(start).filter(({ at }) => at.getTime() - from < lengthMs);
    windows.push(...describeWindow(inWindow, reached.at, rule));
    start += inWindow.length;
  }
  return windows;
}

export function findMostViews(views: readonly PageView[], rule: PageRule) {
  const times = countOnce(views)
    .filter(({ path }) => matchesPath(path, rule.pathContains))
    .map(({ at }) => at.getTime());
  const lengthMs = rule.withinDays * dayMs;
  return Math.max(
    0,
    ...times.map(
      (from, index) => times.slice(index).filter((time) => time - from < lengthMs).length,
    ),
  );
}

function isResting({ lastActedAt, happenedAt }: HoldFacts, restDays: number) {
  return (
    lastActedAt !== null &&
    restDays > 0 &&
    happenedAt.getTime() - lastActedAt.getTime() < restDays * dayMs
  );
}

export function decideHold(facts: HoldFacts, rules: HoldRules): SignalHoldReason | null {
  const checks: [boolean, SignalHoldReason][] = [
    [facts.isOwnCompany, 'own_company'],
    [facts.isDoNotContact, 'do_not_contact'],
    [facts.isLeftOut, 'left_out'],
    [facts.isCustomer === true, 'customer'],
    [facts.isCustomer === null, 'waiting_for_hubspot'],
    [isResting(facts, rules.restDays), 'resting'],
    [facts.actedToday >= rules.mostPerDay, 'daily_limit'],
  ];
  return checks.find(([isHeld]) => isHeld)?.[1] ?? null;
}

export function replayHolds<Item extends Happening>(
  happenings: readonly Item[],
  rules: HoldRules,
): (Item & { hold: SignalHoldReason | null })[] {
  const lastActed = new Map<string, Date>();
  const actedOn = new Map<string, number>();
  return happenings
    .toSorted((left, right) => left.happenedAt.getTime() - right.happenedAt.getTime())
    .map((happening) => {
      const { companyDomain, happenedAt } = happening;
      const day = happenedAt.toISOString().slice(0, 10);
      const actedToday = actedOn.get(day) ?? 0;
      const lastActedAt = lastActed.get(companyDomain) ?? null;
      const facts = { ...happening, isCustomer: false, lastActedAt, actedToday };
      const hold = decideHold(facts, rules);
      if (hold === null) {
        lastActed.set(companyDomain, happenedAt);
        actedOn.set(day, actedToday + 1);
      }
      return { ...happening, hold };
    });
}

function isSameOrBelow(domain: string, own: string) {
  return domain === own || domain.endsWith(`.${own}`);
}

export function isOwnDomain(domain: string, ownDomains: readonly string[]) {
  return ownDomains.some((own) => isSameOrBelow(domain, own) || isSameOrBelow(own, domain));
}
