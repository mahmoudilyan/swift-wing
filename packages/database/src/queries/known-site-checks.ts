import type { SiteCheck } from '@swift-wing/shared';
import { and, eq, gt, isNotNull, ne, or, sql } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { siteChecks } from '../schema/index.ts';

const currentReading = 4;
const hourMs = 60 * 60 * 1000;
const readLastsMs = 7 * 24 * hourMs;
const blockedLastsMs = 24 * hourMs;

function readName(domain: string) {
  return domain.toLowerCase().replace(/^www\./, '');
}

export async function findKnownSiteCheck(
  database: Pick<Database, 'select'>,
  { domain, at }: { domain: string; at: Date },
): Promise<SiteCheck | undefined> {
  const isWithin = (ms: number) => gt(siteChecks.checkedAt, new Date(at.getTime() - ms));
  const [found] = await database
    .select()
    .from(siteChecks)
    .where(
      and(
        eq(siteChecks.domain, readName(domain)),
        eq(siteChecks.reading, currentReading),
        isNotNull(siteChecks.technologies),
        isWithin(readLastsMs),
        or(ne(siteChecks.state, 'blocked'), isWithin(blockedLastsMs)),
      ),
    );
  if (found === undefined || found.state === null || found.checkedAt === null) {
    return undefined;
  }
  const { checkedAt, countryHint, emails, instagram, phones, state, whatsapp } = found;
  const { commercialRegistration, productCount, snapchat, tiktok } = found;
  return {
    ...{ checkedAt, countryHint, emails, instagram, phones, state, whatsapp },
    ...{ commercialRegistration, productCount, snapchat, tiktok },
    technologies: found.technologies ?? [],
    missingTechnologies: found.missingTechnologies ?? [],
    tools: found.tools ?? [],
  };
}

export async function keepSiteCheck(
  database: Pick<Database, 'insert'>,
  { domain, check }: { domain: string; check: SiteCheck },
): Promise<void> {
  const found = {
    ...{ checkedAt: check.checkedAt, state: check.state },
    ...{ countryHint: check.countryHint, whatsapp: check.whatsapp, instagram: check.instagram },
    ...{ tiktok: check.tiktok, snapchat: check.snapchat, reading: currentReading },
    ...{ commercialRegistration: check.commercialRegistration, productCount: check.productCount },
    ...{ emails: [...check.emails], phones: [...check.phones] },
    technologies: [...check.technologies],
    missingTechnologies: [...(check.missingTechnologies ?? [])],
    tools: [...(check.tools ?? [])],
  };
  await database
    .insert(siteChecks)
    .values({ domain: readName(domain), ...found })
    .onConflictDoUpdate({
      target: siteChecks.domain,
      set: found,
      setWhere: sql`coalesce(${siteChecks.checkedAt}, '-infinity') <= excluded.checked_at`,
    });
}
