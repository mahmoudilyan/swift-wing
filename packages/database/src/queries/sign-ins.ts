import type { Platform } from '@swift-wing/shared';
import { and, asc, eq, gt, inArray, lte } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { connectionSignIns } from '../schema/index.ts';
import type { signInStatus } from '../schema/index.ts';
import type { SealedTokens, TokenFacts } from './connections.ts';
import { takeId } from './take-id.ts';

export type SignInStatus = (typeof signInStatus.enumValues)[number];
export type SignIn = typeof connectionSignIns.$inferSelect;

export type SignInOwner = { workspaceId: string; userId: string };

export type NewSignIn = SignInOwner & {
  platform: Platform;
  stateHash: string;
  returnTo: string;
  at: Date;
  expiresAt: Date;
  sealVerifier: (signInId: string) => string | null;
};

const limit = { signIns: 20, forMs: 10 * 60_000 };
const wiped = { accessToken: null, refreshToken: null, codeVerifier: null };

export async function createSignIn(
  database: Database,
  { userId, at, sealVerifier, ...signIn }: NewSignIn,
): Promise<string | undefined> {
  const recent = await database.$count(
    connectionSignIns,
    and(
      eq(connectionSignIns.userId, userId),
      gt(connectionSignIns.createdAt, new Date(at.getTime() - limit.forMs)),
    ),
  );
  if (recent >= limit.signIns) {
    return undefined;
  }
  const id = await takeId(database);
  await database
    .insert(connectionSignIns)
    .values({ ...signIn, id, userId, createdAt: at, codeVerifier: sealVerifier(id) });
  return id;
}

export type SignInClaim =
  { outcome: 'claimed'; signIn: SignIn } | { outcome: 'expired' | 'other_owner' };

export async function claimSignIn(
  database: Pick<Database, 'select' | 'update'>,
  {
    stateHash,
    platform,
    workspaceId,
    userId,
    at,
  }: SignInOwner & { stateHash: string; platform: Platform; at: Date },
): Promise<SignInClaim> {
  const isOpen = and(
    eq(connectionSignIns.stateHash, stateHash),
    eq(connectionSignIns.platform, platform),
    eq(connectionSignIns.status, 'started'),
    gt(connectionSignIns.expiresAt, at),
  );
  const [signIn] = await database
    .update(connectionSignIns)
    .set({ status: 'exchanging' })
    .where(
      and(
        isOpen,
        eq(connectionSignIns.workspaceId, workspaceId),
        eq(connectionSignIns.userId, userId),
      ),
    )
    .returning();
  if (signIn !== undefined) {
    return { outcome: 'claimed', signIn };
  }
  const [other] = await database
    .select({ id: connectionSignIns.id })
    .from(connectionSignIns)
    .where(isOpen);
  return { outcome: other === undefined ? 'expired' : 'other_owner' };
}

export async function offerAccounts(
  database: Pick<Database, 'update'>,
  {
    signInId,
    tokens,
    person,
    expiresAt,
  }: {
    signInId: string;
    tokens: SealedTokens & TokenFacts;
    person: { id: string; name: string | undefined };
    expiresAt: Date;
  },
): Promise<boolean> {
  const { rowCount } = await database
    .update(connectionSignIns)
    .set({
      status: 'choosing',
      codeVerifier: null,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      scopes: [...tokens.scopes],
      accessTokenExpiresAt: tokens.accessTokenExpiresAt ?? null,
      signInEndsAt: tokens.signInEndsAt ?? null,
      externalUserId: person.id,
      externalUserName: person.name ?? null,
      expiresAt,
    })
    .where(and(eq(connectionSignIns.id, signInId), eq(connectionSignIns.status, 'exchanging')));
  return rowCount === 1;
}

export async function findSignIn(
  database: Pick<Database, 'select'>,
  { signInId, workspaceId, userId }: SignInOwner & { signInId: string },
): Promise<SignIn | undefined> {
  const [found] = await database
    .select()
    .from(connectionSignIns)
    .where(
      and(
        eq(connectionSignIns.id, signInId),
        eq(connectionSignIns.workspaceId, workspaceId),
        eq(connectionSignIns.userId, userId),
      ),
    );
  return found;
}

export function endSignIn(
  database: Database | Transaction,
  signInId: string,
): Promise<SignIn | undefined> {
  return database.transaction(async (transaction) => {
    const [open] = await transaction
      .select()
      .from(connectionSignIns)
      .where(
        and(
          eq(connectionSignIns.id, signInId),
          inArray(connectionSignIns.status, ['started', 'exchanging', 'choosing']),
        ),
      )
      .for('update');
    if (open === undefined) {
      return undefined;
    }
    await transaction
      .update(connectionSignIns)
      .set({ status: 'failed', ...wiped })
      .where(eq(connectionSignIns.id, signInId));
    return open;
  });
}

export async function listExpiredSignIns(
  database: Pick<Database, 'select'>,
  { at, limit: maximum }: { at: Date; limit: number },
): Promise<string[]> {
  const found = await database
    .select({ id: connectionSignIns.id })
    .from(connectionSignIns)
    .where(
      and(
        inArray(connectionSignIns.status, ['started', 'exchanging', 'choosing']),
        lte(connectionSignIns.expiresAt, at),
      ),
    )
    .orderBy(asc(connectionSignIns.expiresAt))
    .limit(maximum);
  return found.map(({ id }) => id);
}

export async function purgeSignIns(
  database: Pick<Database, 'delete'>,
  { createdBefore }: { createdBefore: Date },
): Promise<void> {
  await database
    .delete(connectionSignIns)
    .where(
      and(
        inArray(connectionSignIns.status, ['finished', 'failed']),
        lte(connectionSignIns.createdAt, createdBefore),
      ),
    );
}
