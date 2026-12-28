import {
  accountChoiceExpiresAfterMs,
  finishSignIn,
  hashState,
  PlatformError,
  readSignInCallback,
  revokeGrant,
} from '@swift-wing/connections';
import type { SignedInPerson, Tokens } from '@swift-wing/connections';
import { claimSignIn, endSignIn, findLiveConnection, offerAccounts } from '@swift-wing/database';
import type { SignIn, SignInOwner } from '@swift-wing/database';
import type { CompletedSignIn, CompleteSignIn } from '@swift-wing/shared';
import type { ConnectionOptions } from './connection-options.ts';
import {
  belongsToOther,
  gaveNoAnswer,
  gaveNoPermission,
  hasExpired,
  requirePlatform,
} from './connection-refusals.ts';
import { saveAccount } from './save-account.ts';
import type { ChosenPlace } from './save-account.ts';
import { readRedirectUrl, readVerifier } from './start-platform-sign-in.ts';

type Finished = { tokens: Tokens; person: SignedInPerson };

async function claim(
  { access, database }: ConnectionOptions,
  owner: SignInOwner,
  { platform, state }: CompleteSignIn,
) {
  const claimed = await claimSignIn(database, {
    ...owner,
    platform,
    stateHash: hashState(state),
    at: access.now(),
  });
  if (claimed.outcome === 'claimed') {
    return claimed.signIn;
  }
  throw claimed.outcome === 'expired' ? hasExpired(platform) : belongsToOther(platform);
}

async function giveBack(
  { access, database, log }: ConnectionOptions,
  { id, platform }: SignIn,
  { tokens, person }: { tokens: Tokens; person?: SignedInPerson },
) {
  try {
    await revokeGrant(
      { access, database },
      { platform, recordId: id, tokens, personId: person?.id, placeId: undefined },
    );
  } catch (error) {
    if (!(error instanceof PlatformError)) {
      throw error;
    }
    log('warn', 'A platform did not take back a sign-in', { reason: error.message });
  }
}

async function findSameAccount(
  { access, database }: ConnectionOptions,
  { platform, workspaceId }: SignIn,
  { tokens, person }: Finished,
): Promise<ChosenPlace | undefined> {
  if (platform === 'hubspot' || platform === 'slack') {
    return requirePlatform(access, platform).readPlace({ accessToken: tokens.accessToken });
  }
  const live = await findLiveConnection(database, { workspaceId, platform });
  if (live === undefined) {
    return undefined;
  }
  const accounts = await requirePlatform(access, platform).listAccounts({
    accessToken: tokens.accessToken,
    personId: person.id,
  });
  return accounts.find(
    ({ id, unusable }) => id === live.externalAccountId && unusable === undefined,
  );
}

async function offerChoice(
  options: ConnectionOptions,
  { id, workspaceId }: SignIn,
  { tokens, person }: Finished,
) {
  const { access, database } = options;
  return offerAccounts(database, {
    signInId: id,
    person,
    tokens: {
      ...access.sealTokens(tokens, { workspaceId, recordId: id }),
      scopes: tokens.scopes,
      accessTokenExpiresAt: tokens.accessTokenExpiresAt,
      signInEndsAt: tokens.signInEndsAt,
    },
    expiresAt: new Date(access.now().getTime() + accountChoiceExpiresAfterMs),
  });
}

async function connect(
  options: ConnectionOptions,
  signIn: SignIn,
  code: string,
): Promise<'choose_account' | 'connected'> {
  const { access } = options;
  const { id: signInId, platform, returnTo, userId, workspaceId } = signIn;
  const finished = await finishSignIn({
    oauth: requirePlatform(access, platform).oauth,
    code,
    redirectUrl: readRedirectUrl(access, platform),
    codeVerifier: readVerifier(access, signIn),
  });
  if (finished.outcome === 'missing_scopes') {
    await giveBack(options, signIn, finished);
    throw gaveNoPermission(platform, { returnTo });
  }
  const { tokens, person } = finished;
  const place = await findSameAccount(options, signIn, finished);
  const isSaved =
    place === undefined
      ? await offerChoice(options, signIn, finished)
      : (await saveAccount(
          options,
          { workspaceId, userId, platform, signInId, tokens, person },
          place,
        )) !== undefined;
  if (!isSaved) {
    await giveBack(options, signIn, finished);
    throw hasExpired(platform, { returnTo });
  }
  return place === undefined ? 'choose_account' : 'connected';
}

export async function completePlatformSignIn(
  options: ConnectionOptions,
  owner: SignInOwner,
  request: CompleteSignIn,
): Promise<CompletedSignIn> {
  const { database } = options;
  const { platform } = request;
  requirePlatform(options.access, platform);
  const signIn = await claim(options, owner, request);
  const { id: signInId, returnTo } = signIn;
  const callback = readSignInCallback({ code: request.code, error: request.error });
  if (callback.outcome !== 'code') {
    await endSignIn(database, signInId);
    if (callback.outcome === 'failed') {
      throw gaveNoAnswer(platform, { returnTo });
    }
    return { outcome: 'cancelled', signInId, returnTo };
  }
  try {
    return { outcome: await connect(options, signIn, callback.code), signInId, returnTo };
  } catch (error) {
    await endSignIn(database, signInId);
    throw error instanceof PlatformError ? gaveNoAnswer(platform, { returnTo }) : error;
  }
}
