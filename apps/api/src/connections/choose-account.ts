import { PlatformError, revokeSignIn } from '@swift-wing/connections';
import type { AdAccount, Tokens } from '@swift-wing/connections';
import {
  countAudiencesOn,
  endSignIn,
  findLastDisconnect,
  findLiveConnection,
  findSignIn,
  readConnection,
} from '@swift-wing/database';
import type { SignIn, SignInOwner } from '@swift-wing/database';
import type { AdPlatform, SignInAccounts } from '@swift-wing/shared';
import { HttpError } from '../http-error.ts';
import type { ConnectionOptions } from './connection-options.ts';
import { gaveNoAnswer, hasExpired, requirePlatform } from './connection-refusals.ts';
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
    platform === 'hubspot' ||
    platform === 'slack'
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
  const audienceCount = await countAudiencesOn(database, owner);
  return earlier === undefined || (live === undefined && audienceCount === 0)
    ? null
    : { id: earlier.externalAccountId, name: earlier.externalAccountName, audienceCount };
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
  options: ConnectionOptions,
  request: Request,
  accountId: string,
): Promise<{ connectionId: string; platform: SignIn['platform'] } | undefined> {
  const { connectionId, platform, status } = await requireSignIn(options, request);
  if (status !== 'finished' || connectionId === null) {
    return undefined;
  }
  const connection = await readConnection(options.database, connectionId);
  return connection?.externalAccountId === accountId ? { connectionId, platform } : undefined;
}

export async function chooseAccount(
  options: ConnectionOptions,
  { accountId, ...request }: Request & { accountId: string },
): Promise<{ connectionId: string; platform: SignIn['platform'] }> {
  const finished = await findFinished(options, request, accountId);
  if (finished !== undefined) {
    return finished;
  }
  const signIn = openSignIn(options, await requireSignIn(options, request));
  const { platform, tokens } = signIn;
  const accounts = await readAccounts(options, signIn);
  const account = accounts.find(({ id }) => id === accountId);
  if (account === undefined || account.unusable !== undefined) {
    throw new HttpError(409, "This account can't be used.", { code: 'account_unusable' });
  }
  const person = { id: signIn.externalUserId, name: signIn.externalUserName ?? undefined };
  const connectionId = await saveAccount(
    options,
    { ...request, platform, tokens, person },
    account,
  );
  const saved =
    connectionId === undefined
      ? await findFinished(options, request, accountId)
      : { connectionId, platform };
  if (saved === undefined) {
    throw hasExpired(platform);
  }
  return saved;
}

export async function cancelSignIn(options: ConnectionOptions, request: Request): Promise<void> {
  const signIn = await findSignIn(options.database, request);
  const ended = signIn && (await endSignIn(options.database, signIn.id));
  if (ended !== undefined) {
    await revokeSignIn(options, ended);
  }
}
