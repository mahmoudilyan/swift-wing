import { companyCountriesSchema } from '@swift-wing/shared';
import { and, asc, desc, eq, inArray, isNull } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { audiences, audienceTargets, companyCountries, workspaces } from '../schema/index.ts';
import { raiseRevision } from './audience-targets.ts';

type Person = { userId: string; userName: string };

export type CompanyAnswer = {
  workspaceId: string;
  countries: readonly string[];
  person: Person;
  at: Date;
};

export async function findNewestAnswer(database: Pick<Database, 'select'>, workspaceId: string) {
  const [newest] = await database
    .select({
      id: companyCountries.id,
      countries: companyCountries.countries,
      givenByName: companyCountries.givenByName,
      givenAt: companyCountries.givenAt,
    })
    .from(companyCountries)
    .where(eq(companyCountries.workspaceId, workspaceId))
    .orderBy(desc(companyCountries.givenAt), desc(companyCountries.id))
    .limit(1);
  return newest;
}

export async function readCompanyCountries(
  database: Pick<Database, 'select'>,
  workspaceId: string,
): Promise<string[] | null> {
  return (await findNewestAnswer(database, workspaceId))?.countries ?? null;
}

export async function readCompanyAnswer(
  database: Pick<Database, 'select'>,
  workspaceId: string,
): Promise<{ countries: string[]; givenByName: string; givenAt: Date } | null> {
  const newest = await findNewestAnswer(database, workspaceId);
  if (newest === undefined) {
    return null;
  }
  const { countries, givenByName, givenAt } = newest;
  return { countries, givenByName, givenAt };
}

async function requestChecks(transaction: Transaction, workspaceId: string) {
  const live = await transaction
    .select({ id: audiences.id })
    .from(audiences)
    .where(and(eq(audiences.workspaceId, workspaceId), isNull(audiences.deletedAt)))
    .orderBy(asc(audiences.id))
    .for('no key update');
  await transaction
    .update(audienceTargets)
    .set(raiseRevision('daily'))
    .where(
      and(
        inArray(
          audienceTargets.audienceId,
          live.map(({ id }) => id),
        ),
        isNull(audienceTargets.removedAt),
      ),
    );
}

async function lockNewestAnswer(transaction: Transaction, workspaceId: string) {
  await transaction
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .for('no key update');
  return findNewestAnswer(transaction, workspaceId);
}

function isSameChoice(one: readonly string[] | null, other: readonly string[] | null) {
  return one?.join() === other?.join();
}

export async function saveCompanyCountries(
  transaction: Transaction,
  { workspaceId, countries, person, at }: CompanyAnswer,
): Promise<{ previous: string[] | null }> {
  const chosen = companyCountriesSchema.parse(countries);
  const newest = await lockNewestAnswer(transaction, workspaceId);
  const previous = newest?.countries ?? null;
  if (isSameChoice(previous, chosen)) {
    return { previous };
  }
  await transaction.insert(companyCountries).values({
    workspaceId,
    countries: chosen,
    givenBy: person.userId,
    givenByName: person.userName,
    givenAt: newest !== undefined && newest.givenAt > at ? newest.givenAt : at,
  });
  await requestChecks(transaction, workspaceId);
  return { previous };
}

type OtherAnswer = { storedCountries: string[] };
export type FirstAnswerProblem = 'countries_missing' | OtherAnswer;

export async function findOtherAnswer(
  transaction: Transaction,
  {
    workspaceId,
    countries = [],
  }: { workspaceId: string; countries?: readonly string[] | undefined },
): Promise<OtherAnswer | undefined> {
  const stored = await readCompanyCountries(transaction, workspaceId);
  return stored === null ||
    countries.length === 0 ||
    isSameChoice(stored, companyCountriesSchema.parse(countries))
    ? undefined
    : { storedCountries: stored };
}

export async function saveFirstAnswer(
  transaction: Transaction,
  {
    countries,
    ...answer
  }: Omit<CompanyAnswer, 'countries'> & { countries?: readonly string[] | undefined },
): Promise<FirstAnswerProblem | undefined> {
  const stored = (await lockNewestAnswer(transaction, answer.workspaceId))?.countries;
  if (countries === undefined || countries.length === 0) {
    return stored === undefined ? 'countries_missing' : undefined;
  }
  const chosen = companyCountriesSchema.parse(countries);
  if (stored !== undefined && !isSameChoice(stored, chosen)) {
    return { storedCountries: stored };
  }
  await saveCompanyCountries(transaction, { ...answer, countries: chosen });
  return undefined;
}

export type AnsweredCountries =
  { status: 'saved' } | { status: 'admin_only' | 'answered_meanwhile'; stored: string[] };

export function answerCompanyCountries(
  database: Database,
  {
    isAdmin,
    previous,
    ...answer
  }: CompanyAnswer & { isAdmin: boolean; previous: readonly string[] | null },
): Promise<AnsweredCountries> {
  return database.transaction(async (transaction) => {
    const stored = (await lockNewestAnswer(transaction, answer.workspaceId))?.countries;
    const chosen = companyCountriesSchema.parse(answer.countries);
    if (stored !== undefined && !isSameChoice(stored, chosen)) {
      if (!isAdmin) {
        return { status: 'admin_only', stored };
      }
      if (!isSameChoice(stored, previous)) {
        return { status: 'answered_meanwhile', stored };
      }
    }
    await saveCompanyCountries(transaction, answer);
    return { status: 'saved' };
  });
}
