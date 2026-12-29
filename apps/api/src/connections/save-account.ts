import type { AdAccount, SignedInPerson, Tokens } from '@swift-wing/connections';
import { saveConnection } from '@swift-wing/database';
import type { SavedConnection, SignInOwner } from '@swift-wing/database';
import type { Platform } from '@swift-wing/shared';
import { signalAudienceSyncs } from '@swift-wing/workflows/client';
import type { ConnectionOptions } from './connection-options.ts';

export type ChosenPlace = Pick<AdAccount, 'id' | 'name'> &
  Partial<Pick<AdAccount, 'currency' | 'loginAccountId'>>;

export type SignedIn = SignInOwner & {
  platform: Platform;
  signInId: string;
  tokens: Tokens;
  person: SignedInPerson;
  mayReplace: boolean;
};

export async function saveAccount(
  { access, database, signalWithStart }: ConnectionOptions,
  { workspaceId, userId, platform, signInId, tokens, person, mayReplace }: SignedIn,
  { id, name, currency, loginAccountId }: ChosenPlace,
): Promise<SavedConnection> {
  const saved = await saveConnection(database, {
    workspaceId,
    platform,
    signInId,
    person,
    account: { id, name, currency, loginAccountId },
    connectedBy: userId,
    mayReplace,
    scopes: tokens.scopes,
    accessTokenExpiresAt: tokens.accessTokenExpiresAt,
    signInEndsAt: tokens.signInEndsAt,
    seal: (recordId) => access.sealTokens(tokens, { workspaceId, recordId }),
  });
  if (saved.status === 'saved') {
    await signalAudienceSyncs(signalWithStart, saved.targetIds);
  }
  return saved;
}
