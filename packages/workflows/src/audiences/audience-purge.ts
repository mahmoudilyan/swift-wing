import type { TokenVault } from '@swift-wing/connections';
import {
  listConnectedAccounts,
  listSecrets,
  purgeAudiences,
  purgeAudienceSyncs,
  purgeSignIns,
  replaceSecret,
  secretKinds,
} from '@swift-wing/database';
import type { SecretKind } from '@swift-wing/database';
import type { Job } from '../areas/area-activities.ts';
import { forEachOf, ignorePlatformErrors } from './audience-maintenance.ts';
import type { AudienceTools } from './audience-tools.ts';

const dayMs = 86_400_000;
const keptDays = { audiences: 30, syncs: 365, signIns: 1 };
const secretsAtOnce = 500;

const sealedAs: Record<SecretKind, string> = {
  connection_access: 'access_token',
  connection_refresh: 'refresh_token',
  sign_in_access: 'access_token',
  sign_in_refresh: 'refresh_token',
  sign_in_verifier: 'code_verifier',
  member_details: 'details',
  member_sent: 'details',
  calendly_signing: 'signing_key',
};

function createPurgeAudienceRecords({ access, database }: AudienceTools): Job {
  return async () => {
    const daysAgo = (days: number) => new Date(access.now().getTime() - days * dayMs);
    await purgeAudiences(database, { before: daysAgo(keptDays.audiences) });
    await purgeAudienceSyncs(database, { before: daysAgo(keptDays.syncs) });
    await purgeSignIns(database, { createdBefore: daysAgo(keptDays.signIns) });
  };
}

async function rewriteKind(
  { database }: AudienceTools,
  vault: TokenVault,
  kind: SecretKind,
): Promise<number> {
  let after: string | null = null;
  let unreadable = 0;
  for (;;) {
    const secrets: Awaited<ReturnType<typeof listSecrets>> = await listSecrets(database, {
      kind,
      notSealedWith: vault.currentKeyId,
      after,
      limit: secretsAtOnce,
    });
    for (const { id, ownerId, value, workspaceId } of secrets) {
      const place = { workspaceId, recordId: ownerId, column: sealedAs[kind] };
      const opened = vault.open(value, place);
      if (opened === undefined) {
        unreadable += 1;
      } else {
        await replaceSecret(database, { kind, id, from: value, to: vault.seal(opened, place) });
      }
      after = id;
    }
    if (secrets.length < secretsAtOnce) {
      return unreadable;
    }
  }
}

function createRewriteOldCiphertexts(tools: AudienceTools): Job {
  const { access, log } = tools;
  return async () => {
    if (access.vault === undefined) {
      return;
    }
    let remaining = 0;
    for (const kind of secretKinds) {
      remaining += await rewriteKind(tools, access.vault, kind);
    }
    log(remaining === 0 ? 'info' : 'warn', 'Checked which key the stored secrets use', {
      remaining,
    });
  };
}

function createCheckConnections(tools: AudienceTools): Job {
  const { access, database } = tools;
  return async () => {
    const accounts = await listConnectedAccounts(database);
    const reachable = accounts.filter(({ platform }) => access.platformsSetUp.includes(platform));
    await forEachOf(reachable, ({ connectionId, platform }) =>
      ignorePlatformErrors(tools, 'A connected account did not answer', () =>
        access.withAccessToken(connectionId, async ({ accessToken }) => {
          await access.platforms[platform]?.oauth.readPerson({ accessToken });
        }),
      ),
    );
  };
}

export function createAudiencePurge(tools: AudienceTools): Record<string, Job> {
  return {
    purgeAudienceRecords: createPurgeAudienceRecords(tools),
    rewriteOldCiphertexts: createRewriteOldCiphertexts(tools),
    checkConnections: createCheckConnections(tools),
  };
}
