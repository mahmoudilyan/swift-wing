import { PlatformError, revokeGrant } from '@swift-wing/connections';
import { readConnection, wipeConnection } from '@swift-wing/database';
import type { ConnectionRecord } from '@swift-wing/database';
import { ApplicationFailure } from '@temporalio/activity';
import { mayAnswerLater, stopCalendly } from '../signals/stop-calendly.ts';
import type { AudienceActivities } from './audience-activity-types.ts';
import type { AudienceTools } from './audience-tools.ts';

export async function revokeRecord(
  { access, database, log }: Pick<AudienceTools, 'access' | 'database' | 'log'>,
  connection: ConnectionRecord,
): Promise<void> {
  const { accessToken, refreshToken } = access.openTokens(connection);
  if (accessToken === undefined) {
    return;
  }
  const { accessTokenExpiresAt, id, platform, scopes, signInEndsAt } = connection;
  const stored = {
    ...{ accessToken, refreshToken, scopes },
    accessTokenExpiresAt: accessTokenExpiresAt ?? undefined,
    signInEndsAt: signInEndsAt ?? undefined,
  };
  const tokens =
    platform === 'calendly'
      ? await stopCalendly({ access, database, log }, connection, stored)
      : stored;
  const outcome = await revokeGrant(
    { access, database },
    {
      platform,
      recordId: id,
      personId: connection.externalUserId,
      placeId: connection.externalAccountId,
      tokens,
    },
  );
  log('info', 'A connection was closed', { connectionId: id, outcome });
}

export function createCloseActivities(
  tools: AudienceTools,
): Pick<AudienceActivities, 'forgetConnection' | 'revokeConnection'> {
  const { database, log } = tools;
  return {
    revokeConnection: async (connectionId) => {
      const connection = await readConnection(database, connectionId);
      if (connection?.status !== 'closing') {
        return;
      }
      try {
        await revokeRecord(tools, connection);
      } catch (error) {
        if (!(error instanceof PlatformError)) {
          throw error;
        }
        if (mayAnswerLater(error)) {
          throw ApplicationFailure.create({
            message: error.message,
            type: 'PlatformTemporary',
            ...(error.retryAfterMs === undefined ? {} : { nextRetryDelay: error.retryAfterMs }),
          });
        }
        log('warn', 'A platform did not take back a sign-in', {
          connectionId,
          reason: error.message,
        });
      }
    },
    forgetConnection: async (connectionId) => {
      await wipeConnection(database, connectionId);
    },
  };
}
