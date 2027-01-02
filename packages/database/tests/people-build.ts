import { randomUUID } from 'node:crypto';
import type { FoundPerson, RuleGroup } from '@swift-wing/shared';
import { and, eq } from 'drizzle-orm';
import type { Database } from '../src/create-database.ts';
import { readListBuild, savePeoplePage, startListBuild } from '../src/index.ts';
import type { PeopleBuild } from '../src/index.ts';
import { listBuilds, workspaceUsage } from '../src/schema/index.ts';
import { takeFirst } from './take-first.ts';

export const peopleRules: RuleGroup = {
  kind: 'group',
  id: 'top',
  match: 'all',
  rules: [{ kind: 'rule', id: 'a', field: 'job_title', operator: 'any_of', values: ['CEO'] }],
};

export function describePerson(number: number): FoundPerson {
  const text = String(number);
  return {
    name: `Person ${text}`,
    jobTitle: 'CEO',
    company: `Company ${text}`,
    linkedinUrl: `https://www.linkedin.com/in/person-${text}`,
    industry: 'machinery',
    companySize: '201-500',
  };
}

export function describePeople(first: number, last: number) {
  return Array.from({ length: last - first + 1 }, (_, index) => describePerson(first + index));
}

export function describeBuild(
  request: Partial<PeopleBuild> & { workspaceId: string },
): PeopleBuild {
  return {
    requestId: randomUUID(),
    destination: { name: 'New people' },
    rules: peopleRules,
    leaveOutKnown: true,
    leaveOutDoNotContact: true,
    peopleCount: 100,
    at: new Date('2026-12-15T12:00:00Z'),
    ...request,
  };
}

export async function startTestBuild(
  database: Database,
  request: Parameters<typeof describeBuild>[0],
) {
  const result = await startListBuild(database, describeBuild(request));
  if (result.status !== 'started') {
    throw new Error(`The build did not start: ${result.status}`);
  }
  return result;
}

export async function savePage(
  database: Database,
  buildId: string,
  people: readonly FoundPerson[],
  {
    isLast = false,
    branchCount = 1,
    country = null,
  }: { isLast?: boolean; branchCount?: number; country?: string | null } = {},
) {
  const build = await readListBuild(database, buildId);
  if (build === undefined) {
    throw new Error('The build does not exist');
  }
  const { branch, page } = build;
  return savePeoplePage(database, { buildId, branch, page, people, country, isLast, branchCount });
}

export async function readBuildMoney(database: Database, workspaceId: string, buildId: string) {
  const [build, [usage]] = await Promise.all([
    database.select().from(listBuilds).where(eq(listBuilds.id, buildId)),
    database
      .select()
      .from(workspaceUsage)
      .where(
        and(eq(workspaceUsage.workspaceId, workspaceId), eq(workspaceUsage.month, '2026-12-01')),
      ),
  ]);
  const { status, addedCount, spentMicros, reservedMicros } = takeFirst(build);
  return {
    status,
    addedCount,
    build: [spentMicros, reservedMicros],
    month: [usage?.spentMicros, usage?.reservedMicros],
  };
}
