import { createSigningSecret, postWebhook, signWebhook } from '@swift-wing/connections';
import type { ClaimedStep } from '@swift-wing/database';
import { describeHit } from '@swift-wing/shared';
import type { AutomationTools } from './automation-tools.ts';
import { delivered, refused } from './delivery.ts';
import type { Delivery } from './delivery.ts';

function describeSignal({ facts, happenedAt, id, name }: NonNullable<ClaimedStep['signal']>) {
  const { kind, ...details } = facts;
  return {
    ...{ id, name, kind, details },
    description: describeHit(facts),
    happened_at: happenedAt.toISOString(),
  };
}

function writeWebhookBody({ lead, list, sendId, signal, workflow }: ClaimedStep) {
  const { columnsByName, facts, rowId } = lead;
  return JSON.stringify({
    id: sendId,
    workflow,
    list,
    lead: {
      id: rowId,
      fields: facts.fields,
      columns: columnsByName,
      email_verified: facts.isEmailVerified,
    },
    ...(signal === null ? {} : { signal: describeSignal(signal) }),
  });
}

export function createCallWebhook({ findAddresses, now, webhooks }: AutomationTools) {
  return async (claimed: ClaimedStep, url: string): Promise<Delivery> => {
    const { allowsPrivate, signingKey } = webhooks;
    if (signingKey === undefined) {
      return refused('not_set_up');
    }
    const body = writeWebhookBody(claimed);
    const timestamp = String(Math.floor(now().getTime() / 1000));
    const secret = createSigningSecret(signingKey, claimed.workspaceId);
    const result = await postWebhook({
      url,
      body,
      allowsPrivate,
      now,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'user-agent': 'Swiftwing',
        'swiftwing-id': claimed.sendId,
        'swiftwing-timestamp': timestamp,
        'swiftwing-signature': signWebhook({ body, secret, timestamp }),
      },
      ...(findAddresses === undefined ? {} : { findAddresses }),
    });
    switch (result.outcome) {
      case 'delivered':
        return delivered(result.httpStatus);
      case 'refused':
        return refused('address_refused', { httpStatus: result.httpStatus });
      case 'blocked':
        return refused('address_blocked');
      case 'no_answer':
        return { ...result, kind: 'no_answer' };
    }
  };
}
