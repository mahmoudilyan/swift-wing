import { z } from 'zod';
import { readHost, withArticle } from './describe-workflow.ts';
import type { WorkflowStep } from './workflow-definition.ts';

export const workflowFailureCodes = [
  'missing_property',
  'invalid_value',
  'missing_email',
  'signed_out',
  'not_connected',
  'not_set_up',
  'channel_missing',
  'no_answer',
  'maybe_posted',
  'address_refused',
  'address_blocked',
  'lookup_failed',
  'lookup_ended',
  'no_input_column',
  'live_list',
  'list_deleted',
  'list_full',
  'audience_deleted',
  'refused',
  'needs_sign_in',
] as const;
export const workflowFailureCodeSchema = z.enum(workflowFailureCodes);
export type WorkflowFailureCode = z.output<typeof workflowFailureCodeSchema>;

export const workflowFailureDetailSchema = z.object({
  property: z.string().optional(),
  label: z.string().optional(),
  httpStatus: z.number().int().optional(),
});
export type WorkflowFailureDetail = z.output<typeof workflowFailureDetailSchema>;

export type FailedStep = {
  type: WorkflowStep['type'];
  url?: string;
  channel?: { name: string } | null;
};

export type WorkflowFailure = {
  code: WorkflowFailureCode;
  detail: WorkflowFailureDetail | null;
  step: FailedStep | undefined;
  listName?: string | undefined;
};

export type FailureWords = {
  short: string;
  heading: string;
  text: string;
  action: { kind: 'change' | 'sign_in' | 'connect'; label: string } | null;
};

function nameDestination(step: FailedStep | undefined) {
  switch (step?.type) {
    case 'send_to_hubspot':
    case 'if_else':
      return 'HubSpot';
    case 'post_to_slack':
      return 'Slack';
    case 'call_webhook':
      return readHost(step.url ?? '') || 'The webhook';
    case 'add_to_audience':
      return 'The ad account';
    case 'find':
      return 'The lookup';
    default:
      return 'The service';
  }
}

function change(what: string) {
  return { kind: 'change', label: `Change ${what}` } as const;
}

type Words = Record<WorkflowFailureCode, FailureWords>;

function nameChannel(step: FailedStep | undefined) {
  return step?.type === 'post_to_slack' ? `#${step.channel?.name ?? ''}` : 'the channel';
}

function readLabel(detail: WorkflowFailureDetail | null) {
  return detail?.label ?? detail?.property ?? 'value';
}

function listWords({ detail, step, listName = 'The list' }: WorkflowFailure): Words {
  const name = nameDestination(step);
  const label = readLabel(detail);
  const channel = nameChannel(step);
  const answer =
    detail?.httpStatus === undefined ? '' : ` with status ${String(detail.httpStatus)}`;
  return {
    missing_property: {
      short: `HubSpot needs ${withArticle(label)}`,
      heading: `HubSpot needs ${withArticle(label)}`,
      text: 'These leads have none, and your HubSpot account requires one. Fill the column in, or send a fixed value.',
      action: change('what is sent'),
    },
    invalid_value: {
      short: `HubSpot refused ${withArticle(label)}`,
      heading: `HubSpot refused the ${label}`,
      text: "The value isn't one HubSpot accepts.",
      action: change('what is sent'),
    },
    missing_email: {
      short: 'no email',
      heading: 'HubSpot matches by email',
      text: 'These leads have no work email.',
      action: null,
    },
    signed_out: {
      short: `${name} signed out`,
      heading: `${name} signed you out`,
      text: 'Sign in again, then send these leads again.',
      action: { kind: 'sign_in', label: `Sign in to ${name} again` },
    },
    needs_sign_in: {
      short: `${name} needs a new sign-in`,
      heading: `Swiftwing may not look for companies in ${name} yet`,
      text: 'Ask an admin to sign in once more, then send these leads again.',
      action: { kind: 'sign_in', label: `Sign in to ${name} again` },
    },
    not_connected: {
      short: `${name} isn't connected`,
      heading: `${name} isn't connected`,
      text: 'Connect it, then send these leads again.',
      action: { kind: 'connect', label: `Connect ${name}` },
    },
    not_set_up: {
      short: `${name} isn't set up`,
      heading: `${name} isn't set up on this server`,
      text: 'The person who runs this server has to add it.',
      action: null,
    },
    channel_missing: {
      short: 'channel not found',
      heading: `Slack can't find ${channel}`,
      text: 'It was deleted, archived, or is private.',
      action: change('the channel'),
    },
    no_answer: {
      short: `${name} didn't answer`,
      heading: `${name} didn't answer`,
      text: 'We tried for 24 hours.',
      action: null,
    },
    maybe_posted: {
      short: "Slack didn't answer",
      heading: "Slack didn't answer",
      text: 'The message may already be there. Check the channel before you send again.',
      action: null,
    },
    address_refused: {
      short: 'webhook refused',
      heading: `${name} refused these leads`,
      text: `It answered${answer}.`,
      action: change('the address'),
    },
    address_blocked: {
      short: 'webhook not reachable',
      heading: `${name} can't be called`,
      text: 'The address leads to a private network.',
      action: change('the address'),
    },
    lookup_failed: {
      short: 'lookup failed',
      heading: "The lookup didn't get an answer",
      text: 'Nothing was found out about these leads.',
      action: null,
    },
    lookup_ended: {
      short: 'run ended',
      heading: 'The run was ended',
      text: 'Somebody ended it before these leads had their turn.',
      action: null,
    },
    no_input_column: {
      short: 'no column to look up with',
      heading: `${listName} has no ${label} column`,
      text: 'Add one, or choose another column to look up with.',
      action: change('what is used'),
    },
    live_list: {
      short: "a live list can't be looked up",
      heading: `${listName} is a live list`,
      text: "Columns can't be added to a list that fills itself. Start from another list.",
      action: null,
    },
    list_deleted: {
      short: 'the list was deleted',
      heading: 'The list was deleted',
      text: 'Choose another one.',
      action: change('the list'),
    },
    list_full: {
      short: 'the list is full',
      heading: 'The list is full',
      text: 'It has no room for more leads. Take some out, or choose another list.',
      action: change('the list'),
    },
    audience_deleted: {
      short: 'the audience was deleted',
      heading: 'The audience was deleted',
      text: 'Choose another one.',
      action: change('the audience'),
    },
    refused: {
      short: `${name} refused`,
      heading: `${name} refused these leads`,
      text: "It didn't say why.",
      action: null,
    },
  };
}

export function describeFailure(failure: WorkflowFailure): FailureWords {
  return listWords(failure)[failure.code];
}
