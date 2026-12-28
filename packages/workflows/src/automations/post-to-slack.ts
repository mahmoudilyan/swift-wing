import { findDestination } from '@swift-wing/database';
import type { ClaimedDigest, ClaimedStep } from '@swift-wing/database';
import { describeHit, fillMessage, findLeadName } from '@swift-wing/shared';
import type { LeadFacts } from '@swift-wing/shared';
import type { AutomationTools } from './automation-tools.ts';
import { delivered, readPlatformError, refused } from './delivery.ts';
import type { Delivery } from './delivery.ts';

type SlackStep = ClaimedDigest['step'];
type Post = { workspaceId: string; step: SlackStep; text: string };

const listedLeads = 20;

function escapeSlack(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replace(/\s+/g, ' ');
}

function nameLead({ fields }: LeadFacts) {
  const { company, name } = fields;
  const parts = name && company ? [name, company] : [findLeadName(fields)];
  return parts.map((part) => escapeSlack(part)).join(', ') || 'Unnamed lead';
}

function writeMessage({ message }: SlackStep, facts: LeadFacts) {
  const fields = { ...facts.fields, name: findLeadName(facts.fields) };
  return fillMessage(message, { ...facts, fields }, escapeSlack);
}

export function writeLeadMessage(
  step: SlackStep,
  { facts }: Pick<ClaimedStep['lead'], 'facts'>,
  signal: Pick<NonNullable<ClaimedStep['signal']>, 'facts'> | null = null,
) {
  const text = writeMessage(step, facts) || nameLead(facts);
  return signal === null
    ? text
    : `${text}
${escapeSlack(describeHit(signal.facts))}`;
}

function writeGroupHeading(step: SlackStep, leads: ClaimedDigest['leads']) {
  const texts = new Set(leads.map(({ facts }) => writeMessage(step, facts)));
  const [only = ''] = texts;
  return texts.size === 1
    ? only
    : fillMessage(step.message, { fields: {}, columns: {}, isEmailVerified: false });
}

export function writeGroupMessage(
  { leads, step, workflow }: Pick<ClaimedDigest, 'leads' | 'step' | 'workflow'>,
  appUrl: string | undefined,
) {
  const link = URL.parse(`/workflows/${workflow.id}`, appUrl)?.href;
  const more = leads.length - listedLeads;
  return [
    writeGroupHeading(step, leads),
    ...leads.slice(0, listedLeads).map(({ facts }) => nameLead(facts)),
    ...(more > 0 ? [`and ${String(more)} more`] : []),
    ...(link === undefined ? [] : [`<${link}|${escapeSlack(workflow.name)}>`]),
  ]
    .filter((line) => line !== '')
    .join('\n');
}

export function createPostToSlack({ access, database }: AutomationTools) {
  return async ({ workspaceId, step, text }: Post): Promise<Delivery> => {
    const { slack } = access.platforms;
    const { connectionId } = await findDestination(database, {
      workspaceId,
      platform: 'slack',
      platformsSetUp: access.platformsSetUp,
    });
    if (slack === undefined || connectionId === null) {
      return refused('not_connected');
    }
    const channelId = step.channel?.id;
    if (channelId === undefined) {
      return refused('channel_missing');
    }
    try {
      const result = await access.withAccessToken(connectionId, ({ accessToken }) =>
        slack.postMessage({ accessToken, channelId, text }),
      );
      switch (result.outcome) {
        case 'posted':
          return delivered();
        case 'channel_missing':
          return refused('channel_missing');
        case 'not_sent':
          return { kind: 'no_answer', isUnsent: true, retryAfterMs: result.retryAfterMs };
        case 'unknown':
          return {
            kind: 'answered',
            answer: { status: 'unknown', verdict: { kind: 'fail', code: 'maybe_posted' } },
          };
      }
    } catch (error) {
      return readPlatformError(error, { isRepeatable: false });
    }
  };
}
