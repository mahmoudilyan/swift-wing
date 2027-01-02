import { PlatformError, revokeSignIn } from '@swift-wing/connections';
import type { AdAccount, Tokens } from '@swift-wing/connections';
import {
  countAudiencesOn,
  countStaying,
  endSignIn,
  findLastDisconnect,
  findLiveConnection,
  findSignIn,
  readConnection,
} from '@swift-wing/database';
import type { SignIn, SignInOwner } from '@swift-wing/database';
import { isAdPlatform } from '@swift-wing/shared';
import type { AdPlatform, SignInAccounts } from '@swift-wing/shared';
import { HttpError } from '../http-error.ts';
import type { ConnectionOptions } from './connection-options.ts';
import { gaveNoAnswer, hasExpired, mayNotReplace, requirePlatform } from './connection-refusals.ts';
import { saveAccount } from './save-account.ts';

type Request = SignInOwner & { signInId: string };
type OpenSignIn = SignIn & { platform: AdPlatform; tokens: Tokens; externalUserId: string };

export const noSignIn = 'This sign-in does not exist.';

function openSignIn({ access }: ConnectionOptions, signIn: SignIn): OpenSignIn {
  const { expiresAt, externalUserId, platform, status } = signIn;
  const { accessToken, refreshToken } = access.openTokens(signIn);
  if (
    status !== 'choosing' ||
    expiresAt <= access.now() ||
    accessToken === undefined ||
    externalUserId === null ||
    !isAdPlatform(platform)
  ) {
    throw hasExpired(platform);
  }
  const tokens = {
    accessToken,
    refreshToken,
    scopes: signIn.scopes ?? [],
    accessTokenExpiresAt: signIn.accessTokenExpiresAt ?? undefined,
    signInEndsAt: signIn.signInEndsAt ?? undefined,
  };
  return { ...signIn, platform, tokens, externalUserId };
}

async function requireSignIn({ database }: ConnectionOptions, request: Request) {
  const signIn = await findSignIn(database, request);
  if (signIn === undefined) {
    throw new HttpError(404, noSignIn);
  }
  return signIn;
}

async function readAccounts(
  { access }: ConnectionOptions,
  { platform, tokens, externalUserId }: OpenSignIn,
): Promise<readonly AdAccount[]> {
  const adapter = requirePlatform(access, platform);
  try {
    return await adapter.listAccounts({
      accessToken: tokens.accessToken,
      personId: externalUserId,
    });
  } catch (error) {
    if (!(error instanceof PlatformError)) {
      throw error;
    }
    throw error.kind === 'signed_out' ? hasExpired(platform) : gaveNoAnswer(platform);
  }
}

async function findReplaced(
  { database }: ConnectionOptions,
  { platform, workspaceId }: OpenSignIn,
): Promise<SignInAccounts['replacesAccount']> {
  const owner = { workspaceId, platform };
  const live = await findLiveConnection(database, owner);
  const earlier = live ?? (await findLastDisconnect(database, owner));
  if (earlier === undefined) {
    return null;
  }
  const { externalAccountId: id, externalAccountName: name } = earlier;
  const [audienceCount, { stayingCount, leavingCount }] = await Promise.all([
    countAudiencesOn(database, owner),
    countStaying(database, { ...owner, externalAccountId: id }),
  ]);
  return live === undefined && audienceCount + stayingCount === 0
    ? null
    : { id, name, audienceCount, stayingCount, leavingCount };
}

export async function listSignInAccounts(
  options: ConnectionOptions,
  request: Request,
): Promise<SignInAccounts> {
  const signIn = openSignIn(options, await requireSignIn(options, request));
  const [accounts, replacesAccount] = await Promise.all([
    readAccounts(options, signIn),
    findReplaced(options, signIn),
  ]);
  const shown = accounts.map(({ id, name, currency, unusable = null }) => ({
    id,
    name,
    currency,
    unusable,
  }));
  return {
    platform: signIn.platform,
    personName: signIn.externalUserName,
    replacesAccount,
    accounts: [
      ...shown.filter(({ unusable }) => unusable === null),
      ...shown.filter(({ unusable }) => unusable !== null),
    ],
  };
}

async function findFinished(
  { database }: ConnectionOptions,
  { connectionId, platform, status }: SignIn,
  accountId: string,
): Promise<{ connectionId: string; platform: SignIn['platform'] } | undefined> {
  if (status !== 'finished' || connectionId === null) {
    return undefined;
  }
  const connection = await readConnection(database, connectionId);
  return connection?.externalAccountId === accountId ? { connectionId, platform } : undefined;
}

export async function chooseAccount(
  options: ConnectionOptions,
  { accountId, mayReplace, ...request }: Request & { accountId: string; mayReplace: boolean },
): Promise<{ connectionId: string; platform: SignIn['platform'] }> {
  const found = await requireSignIn(options, request);
  const finished = await findFinished(options, found, accountId);
  if (finished !== undefined) {
    return finished;
  }
  const signIn = openSignIn(options, found);
  const { platform, tokens } = signIn;
  const accounts = await readAccounts(options, signIn);
  const account = accounts.find(({ id }) => id === accountId);
  if (account === undefined || account.unusable !== undefined) {
    throw new HttpError(409, "This account can't be used.", { code: 'account_unusable' });
  }
  const person = { id: signIn.externalUserId, name: signIn.externalUserName ?? undefined };
  const saved = await saveAccount(
    options,
    { ...request, platform, tokens, person, mayReplace },
    account,
  );
  if (saved.status === 'other_account') {
    throw mayNotReplace(platform);
  }
  if (saved.status === 'saved') {
    return { connectionId: saved.connectionId, platform };
  }
  const byAnother = await findFinished(options, await requireSignIn(options, request), accountId);
  if (byAnother === undefined) {
    throw hasExpired(platform);
  }
  return byAnother;
}

export async function cancelSignIn(options: ConnectionOptions, request: Request): Promise<void> {
  const signIn = await findSignIn(options.database, request);
  const ended = signIn && (await endSignIn(options.database, signIn.id));
  if (ended !== undefined) {
    await revokeSignIn(options, ended);
  }
}
