import { describeStartsWhen, describeStep, formatCredits, listSteps } from '@swift-wing/shared';
import type {
  WorkflowDefinition,
  WorkflowDetail,
  WorkflowNames,
  WorkflowState,
} from '@swift-wing/shared';
import type { IconName } from '@swift-wing/ui';
import { formatCount, formatNumber } from '../format-count.ts';
import { describeOnTheirWay } from './describe-last-run.ts';
import type { TestSummary } from './describe-test.ts';
import { formatNext, formatWhen } from './format-when.ts';
import type { Clock } from './format-when.ts';

export type StatusWords = {
  icon: IconName;
  title: string;
  text: string;
  canGetCredits?: boolean;
};

type Situation = {
  workflow: Pick<WorkflowDetail, 'definition' | 'enabled' | 'state' | 'statistics'>;
  names: WorkflowNames;
  clock: Clock;
};

const testIcons = { running: 'running', finished: 'check', failed: 'failed' } as const;

function listFailedSteps({ definition, statistics }: Situation['workflow']) {
  return listSteps(definition)
    .map(({ step }) => ({ step, failed: statistics.steps[step.id]?.failed ?? 0 }))
    .filter(({ failed }) => failed > 0);
}

function describeFailed({ names, workflow }: Situation): StatusWords {
  const failed = listFailedSteps(workflow);
  const [first] = failed;
  const place =
    failed.length === 1 && first !== undefined
      ? describeStep(first.step, names).name
      : `${failed.length} steps`;
  const { finished } = workflow.statistics;
  const { leadCount, onTheirWay } = workflow.state;
  const others = finished === 0 ? '' : `The other ${formatNumber(finished)} went through`;
  return {
    icon: 'failed',
    title: `${formatCount(leadCount, 'lead')} stopped at ${place}`,
    text: onTheirWay === 0 ? others : describeOnTheirWay(onTheirWay),
  };
}

function describeFirstLead(definition: WorkflowDefinition, names: WorkflowNames) {
  const { start } = definition;
  if (start === null || start.type === 'by_hand') {
    return 'It starts when you send leads through it';
  }
  const words = describeStartsWhen(start, names);
  const lowered = words.charAt(0).toLowerCase() + words.slice(1);
  return start.type === 'schedule'
    ? `It starts ${/^(day|the)/.test(lowered) ? 'on ' : ''}${lowered}`
    : `It starts when ${lowered}`;
}

function describeQuiet({ clock, names, workflow }: Situation): StatusWords {
  const { definition, enabled, state, statistics } = workflow;
  if (!enabled) {
    return { icon: 'dash', title: 'Off', text: "Leads that arrive now don't go through it" };
  }
  const at = statistics.lastFinishedAt ?? state.at;
  return state.kind === 'not_run' || at === null
    ? { icon: 'dash', title: 'No leads yet', text: describeFirstLead(definition, names) }
    : {
        icon: 'check',
        title: 'All leads through',
        text: `The last one ${formatWhen(at, clock)}`,
      };
}

const describers: Record<WorkflowState['kind'], (situation: Situation) => StatusWords> = {
  failed: describeFailed,
  list_deleted: () => ({
    icon: 'failed',
    title: 'The list was deleted',
    text: 'Choose another list to start from',
  }),
  no_credits: ({ workflow: { state } }) => ({
    icon: 'pause',
    title: 'Paused, no credits left this month',
    text: `${formatCount(state.leadCount, 'lead')} ${state.leadCount === 1 ? 'waits' : 'wait'}`,
    canGetCredits: true,
  }),
  our_problem: () => ({
    icon: 'pause',
    title: 'Paused, a problem on our side',
    text: 'Resumes by itself',
  }),
  running: ({ workflow: { state } }) => ({
    icon: 'running',
    title: 'Running',
    text: describeOnTheirWay(state.leadCount),
  }),
  waiting: ({ clock, workflow: { state } }) => ({
    icon: 'queued',
    title: `${formatCount(state.leadCount, 'lead')} ${state.leadCount === 1 ? 'is' : 'are'} waiting`,
    text: state.at === null ? '' : `The next one goes on ${formatNext(state.at, clock)}`,
  }),
  finished: describeQuiet,
  not_run: describeQuiet,
};

export function describeStatusBar(situation: Situation) {
  return describers[situation.workflow.state.kind](situation);
}

export function describeTestStatus({ status, text, title }: TestSummary): StatusWords {
  return { icon: testIcons[status], title, text };
}

export function describeMonth({ creditMicros, started }: WorkflowDetail['statistics']) {
  return `${formatCount(started, 'lead')} and ${formatCredits(creditMicros)} this month`;
}
