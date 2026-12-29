import { randomBytes } from 'node:crypto';
import { PlatformError } from '@swift-wing/connections';
import type { PlatformErrorKind } from '@swift-wing/connections';
import {
  listDueSubscriptions,
  readSubscription,
  replaceSubscription,
  saveSubscription,
} from '@swift-wing/database';
import type { CalendlySubscription, DueSubscription } from '@swift-wing/database';
import type { Job } from '../areas/area-activities.ts';
import { forEachOf, ignorePlatformErrors } from '../audiences/audience-maintenance.ts';
import type { AudienceTools } from '../audiences/audience-tools.ts';
import { openCalendly } from './calendly-tools.ts';
import type { CalendlyConnection, CalendlyTools } from './calendly-tools.ts';

const accountsAtOnce = 50;
const minuteMs = 60_000;
const checkEveryMs = 30 * minuteMs;
const tryAgainMs = 5 * minuteMs;
const passing: ReadonlySet<PlatformErrorKind> = new Set(['rate_limited', 'temporary']);

function later(at: Date, ms: number) {
  return new Date(at.getTime() + ms);
}

async function switchOn(
  tools: CalendlyTools,
  { accessToken, connection }: CalendlyConnection,
  replaced: CalendlySubscription | null,
) {
  const { access, appUrl, calendly, database, vault } = tools;
  const externalId = replaced?.externalId ?? null;
  if (externalId !== null) {
    await ignorePlatformErrors(tools, 'Calendly did not remove its old messages', () =>
      calendly.unsubscribe({ accessToken, externalId }),
    );
  }
  const at = access.now();
  const { id: connectionId, workspaceId } = connection;
  const signingKey = randomBytes(32).toString('base64url');
  const subscriptionId = await replaceSubscription(database, {
    ...{ workspaceId, connectionId, replacesId: replaced?.id ?? null, at },
    seal: (recordId) => vault.seal(signingKey, { workspaceId, recordId, column: 'signing_key' }),
  });
  if (subscriptionId === undefined) {
    return;
  }
  const callbackUrl = new URL(`/webhooks/calendly/${subscriptionId}`, appUrl).href;
  const made = await calendly.subscribe({ accessToken, callbackUrl, signingKey });
  await saveSubscription(database, subscriptionId, {
    ...{ ...made, heardUntil: at, refusedAt: null },
    nextCheckAt: later(at, checkEveryMs),
  });
}

async function keep(
  tools: CalendlyTools,
  account: CalendlyConnection,
  subscription: CalendlySubscription | null,
) {
  const externalId = subscription?.externalId ?? null;
  if (subscription === null || externalId === null) {
    return switchOn(tools, account, subscription);
  }
  const { access, calendly, database } = tools;
  const { accessToken } = account;
  const state = await calendly.readSubscription({ accessToken, externalId });
  if (!state?.isActive) {
    return switchOn(tools, account, subscription);
  }
  const at = access.now();
  await saveSubscription(database, subscription.id, {
    ...(state.isFailing ? {} : { heardUntil: at }),
    ...{ refusedAt: null, nextCheckAt: later(at, checkEveryMs) },
  });
}

async function postpone({ access, database }: CalendlyTools, error: PlatformError, id: string) {
  const subscription = await readSubscription(database, id);
  if (subscription === undefined) {
    return;
  }
  const at = access.now();
  await saveSubscription(
    database,
    subscription.id,
    passing.has(error.kind)
      ? { nextCheckAt: later(at, Math.max(tryAgainMs, error.retryAfterMs ?? 0)) }
      : { refusedAt: at, nextCheckAt: later(at, checkEveryMs) },
  );
}

async function keepOne(
  tools: CalendlyTools,
  { connectionId, subscription }: DueSubscription,
): Promise<void> {
  try {
    await tools.access.withAccessToken(connectionId, (account) =>
      keep(tools, account, subscription),
    );
  } catch (error) {
    if (!(error instanceof PlatformError)) {
      throw error;
    }
    tools.log('warn', 'Calendly was not asked for its messages', {
      connectionId,
      reason: error.message,
    });
    await postpone(tools, error, connectionId);
  }
}

export function createKeepCalendly(audienceTools: AudienceTools): Job {
  const tools = openCalendly(audienceTools);
  return async () => {
    if (tools === undefined) {
      return;
    }
    const due = await listDueSubscriptions(tools.database, {
      at: tools.access.now(),
      limit: accountsAtOnce,
    });
    await forEachOf(due, (subscription) => keepOne(tools, subscription));
  };
}
