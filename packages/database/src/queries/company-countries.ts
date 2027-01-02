import { companyCountriesSchema } from '@swift-wing/shared';
import { and, asc, desc, eq, inArray, isNull } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { audiences, audienceTargets, companyCountries, workspaces } from '../schema/index.ts';
import { raiseRevision } from './audience-targets.ts';

export type CompanyAnswer = {
  workspaceId: string;
  countries: readonly string[];
  person: { userId: string; userName: string };
  at: Date;
};

export async function findNewestAnswer(database: Pick<Database, 'select'>, workspaceId: string) {
  const [newest] = await database
    .select({
      id: companyCountries.id,
      countries: companyCountries.countries,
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

export async function saveCompanyCountries(
  transaction: Transaction,
  { workspaceId, countries, person, at }: CompanyAnswer,
): Promise<{ previous: string[] | null }> {
  const chosen = companyCountriesSchema.parse(countries);
  await transaction
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .for('no key update');
  const newest = await findNewestAnswer(transaction, workspaceId);
  const previous = newest?.countries ?? null;
  if (previous?.join() === chosen.join()) {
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
