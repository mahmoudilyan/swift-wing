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
import { isAdPlatform } from '@swift-wing/shared';
import type { CompletedSignIn, CompleteSignIn } from '@swift-wing/shared';
import type { ConnectionOptions } from './connection-options.ts';
import {
  belongsToOther,
  gaveNoAnswer,
  gaveNoPermission,
  hasExpired,
  mayNotReplace,
  requirePlatform,
} from './connection-refusals.ts';
import { saveAccount } from './save-account.ts';
import type { ChosenPlace } from './save-account.ts';
import { readRedirectUrl, readVerifier } from './start-platform-sign-in.ts';

type Finished = { tokens: Tokens; person: SignedInPerson };
type FoundPlace = { place: ChosenPlace; replaces?: never } | { place?: never; replaces: boolean };
type Kept = 'choose_account' | 'connected' | 'other_account' | 'sign_in_used';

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

async function findPlace(
  { access, database }: ConnectionOptions,
  { platform, workspaceId }: SignIn,
  { tokens, person }: Finished,
): Promise<FoundPlace> {
  if (!isAdPlatform(platform)) {
    const { accessToken } = tokens;
    return { place: await requirePlatform(access, platform).readPlace({ accessToken }) };
  }
  const live = await findLiveConnection(database, { workspaceId, platform });
  if (live === undefined) {
    return { replaces: false };
  }
  const accounts = await requirePlatform(access, platform).listAccounts({
    accessToken: tokens.accessToken,
    personId: person.id,
  });
  const place = accounts.find(
    ({ id, unusable }) => id === live.externalAccountId && unusable === undefined,
  );
  return place === undefined ? { replaces: true } : { place };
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

async function keep(
  options: ConnectionOptions,
  signIn: SignIn,
  { mayReplace, ...finished }: Finished & { mayReplace: boolean },
): Promise<Kept> {
  const { id: signInId, platform, userId, workspaceId } = signIn;
  const { place, replaces } = await findPlace(options, signIn, finished);
  if (place !== undefined) {
    const owner = { workspaceId, userId, platform, signInId };
    const { status } = await saveAccount(options, { ...owner, ...finished, mayReplace }, place);
    return status === 'saved' ? 'connected' : status;
  }
  if (replaces && !mayReplace) {
    return 'other_account';
  }
  return (await offerChoice(options, signIn, finished)) ? 'choose_account' : 'sign_in_used';
}

async function connect(
  options: ConnectionOptions,
  signIn: SignIn,
  { code, mayReplace }: { code: string; mayReplace: boolean },
): Promise<'choose_account' | 'connected'> {
  const { access } = options;
  const { platform, returnTo } = signIn;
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
  const kept = await keep(options, signIn, { tokens, person, mayReplace });
  if (kept === 'connected' || kept === 'choose_account') {
    return kept;
  }
  await giveBack(options, signIn, finished);
  throw kept === 'other_account'
    ? mayNotReplace(platform, { returnTo })
    : hasExpired(platform, { returnTo });
}

export async function completePlatformSignIn(
  options: ConnectionOptions,
  owner: SignInOwner,
  request: CompleteSignIn & { mayReplace: boolean },
): Promise<CompletedSignIn> {
  const { database } = options;
  const { mayReplace, platform } = request;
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
    const { code } = callback;
    return { outcome: await connect(options, signIn, { code, mayReplace }), signInId, returnTo };
  } catch (error) {
    await endSignIn(database, signInId);
    throw error instanceof PlatformError ? gaveNoAnswer(platform, { returnTo }) : error;
  }
}
