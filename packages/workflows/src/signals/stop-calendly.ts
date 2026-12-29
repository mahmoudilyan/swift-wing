import { PlatformError } from '@swift-wing/connections';
import type { CalendlyAccount, Tokens } from '@swift-wing/connections';
import { readSubscription, saveConnectionTokens } from '@swift-wing/database';
import type { ConnectionRecord } from '@swift-wing/database';
import type { AudienceTools } from '../audiences/audience-tools.ts';

type Tools = Pick<AudienceTools, 'access' | 'database' | 'log'>;

export function mayAnswerLater(error: PlatformError) {
  return error.kind === 'temporary' || error.kind === 'rate_limited';
}

async function renewTokens(
  { access, database }: Tools,
  { calendly, connection }: { calendly: CalendlyAccount; connection: ConnectionRecord },
  tokens: Tokens,
): Promise<Tokens> {
  const { accessTokenExpiresAt, refreshToken } = tokens;
  const endsAt = accessTokenExpiresAt?.getTime() ?? 0;
  if (
    refreshToken === undefined ||
    endsAt - access.now().getTime() > calendly.oauth.refreshAheadMs
  ) {
    return tokens;
  }
  const { id: connectionId, tokenVersion, workspaceId } = connection;
  const renewed = await calendly.oauth.refresh({ refreshToken });
  await saveConnectionTokens(database, {
    ...{ connectionId, tokenVersion },
    tokens: { ...renewed, ...access.sealTokens(renewed, { workspaceId, recordId: connectionId }) },
  });
  return renewed;
}

export async function stopCalendly(
  tools: Tools,
  connection: ConnectionRecord,
  tokens: Tokens,
): Promise<Tokens> {
  const { access, database, log } = tools;
  const { calendly } = access.platforms;
  const externalId = (await readSubscription(database, connection.id))?.externalId ?? null;
  if (calendly === undefined || externalId === null) {
    return tokens;
  }
  let latest = tokens;
  try {
    latest = await renewTokens(tools, { calendly, connection }, tokens);
    await calendly.unsubscribe({ accessToken: latest.accessToken, externalId });
  } catch (error) {
    if (!(error instanceof PlatformError) || mayAnswerLater(error)) {
      throw error;
    }
    log('warn', 'Calendly did not remove its messages', {
      connectionId: connection.id,
      reason: error.message,
    });
  }
  return latest;
}
