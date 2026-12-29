import { asksHubspot, isAboutHubspot } from './hubspot-records.ts';
import { platformLabels } from './workflow-context.ts';
import type { AccountState, Platform, WorkflowContext } from './workflow-context.ts';
import type {
  IfElseStep,
  LeafStep,
  WorkflowRuleField,
  WorkflowDefinition,
  WorkflowRule,
  WorkflowStep,
} from './workflow-definition.ts';

const maximumWaitDays = 90;

export type WorkflowProblem = {
  stepId: string | null;
  field: string;
  blocks: 'save' | 'use';
  message: string;
};

export type Finding = Omit<WorkflowProblem, 'stepId'>;
export type Situation = {
  context: WorkflowContext;
  definition: WorkflowDefinition;
  before: readonly WorkflowStep[];
};
type StepOf<Type extends LeafStep['type']> = Extract<LeafStep, { type: Type }>;

export function save(field: string, message: string): Finding {
  return { field, blocks: 'save', message };
}

export function when(isProblem: boolean, finding: Finding) {
  return isProblem ? [finding] : [];
}

export function isTimeZone(name: string) {
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: name }).format(0) !== '';
  } catch {
    return false;
  }
}

function findAccountProblem(platform: Platform, state: AccountState): Finding[] {
  return when(state !== 'connected', {
    field: 'account',
    blocks: 'use',
    message: `${platformLabels[platform]} isn't connected`,
  });
}

export function findStartList({ definition, context }: Pick<Situation, 'definition' | 'context'>) {
  const sheetId = definition.start?.sheetId ?? null;
  return context.lists.find(({ id }) => id === sheetId);
}

function findReferenceProblem(
  field: string,
  reference: WorkflowRuleField | null | undefined,
  situation: Situation,
) {
  const { start } = situation.definition;
  const list = findStartList(situation);
  const isListUnknown = start === null || (start.sheetId !== null && list === undefined);
  if (reference?.kind !== 'column' || isListUnknown) {
    return [];
  }
  return when(
    !(list?.columns ?? []).some(({ id }) => id === reference.columnId),
    save(field, `This column isn't in ${list?.name ?? 'every list'}. Choose another.`),
  );
}

function findLookupProblems(step: StepOf<'find'>, situation: Situation) {
  const { start } = situation.definition;
  const list = findStartList(situation);
  const usesExistingColumn = list?.columns.some(({ output }) => output === step.output) ?? false;
  const needed = step.output === 'company_domain' ? [] : (['name'] as const);
  const isLive = list?.live ?? false;
  const hasLeft = situation.before.some(
    (earlier) =>
      earlier.type === 'change_list' &&
      earlier.action === 'take_out' &&
      earlier.sheetId !== null &&
      earlier.sheetId === start?.sheetId,
  );
  return [
    ...when(isLive, save('place', 'A live list fills itself. Start from a list you can add to.')),
    ...when(hasLeft, save('place', 'Leads have left the list by now. Move this step up.')),
    ...(usesExistingColumn ? [] : [...needed, 'company' as const]).flatMap((name) => [
      ...when(
        step.inputs[name] === undefined,
        save(`inputs.${name}`, `Choose where the ${name} comes from`),
      ),
      ...findReferenceProblem(`inputs.${name}`, step.inputs[name], situation),
    ]),
  ];
}

function hasNoValue({ value }: WorkflowRule) {
  return (
    (value.kind === 'text' && value.texts.length === 0) ||
    (value.kind === 'number' && value.number === null)
  );
}

function hasWrongState({ field }: WorkflowRule, state: string) {
  const isWorkEmail = field.kind === 'field' && field.field === 'work_email';
  return state === 'known' || (state !== 'empty' && !isWorkEmail);
}

function isAboutEquality({ operator }: WorkflowRule) {
  return operator === 'is' || operator === 'is_not';
}

function asksForOther({ value }: WorkflowRule) {
  return value.kind !== 'state' || value.state !== 'known';
}

function hasWrongValue(rule: WorkflowRule) {
  const { operator, value } = rule;
  if (isAboutHubspot(rule)) {
    return !isAboutEquality(rule) || asksForOther(rule);
  }
  const comparesSize = operator === 'is_over' || operator === 'is_under';
  if (comparesSize || value.kind === 'number') {
    return !comparesSize || value.kind !== 'number';
  }
  if (value.kind === 'text') {
    return false;
  }
  return !isAboutEquality(rule) || hasWrongState(rule, value.state);
}

function findRuleProblems(rule: WorkflowRule, situation: Situation) {
  const field = `rules.${rule.id}`;
  return [
    ...findReferenceProblem(field, rule.field, situation),
    ...(hasNoValue(rule)
      ? [save(field, 'Choose a value')]
      : when(hasWrongValue(rule), save(field, 'Choose another value'))),
  ];
}

function findHubspotReadProblem(step: WorkflowStep, { accounts }: WorkflowContext) {
  const { readsCompanies, state } = accounts.hubspot;
  if (!asksHubspot(step)) {
    return [];
  }
  return [
    ...findAccountProblem('hubspot', state),
    ...when(state === 'connected' && !readsCompanies, {
      field: 'account',
      blocks: 'use',
      message: 'An admin has to sign in to HubSpot once more',
    }),
  ];
}

function findIfElseProblems(step: IfElseStep, situation: Situation) {
  return step.rules.length === 0
    ? [save('rules', 'Add a rule')]
    : [
        ...step.rules.flatMap((rule) => findRuleProblems(rule, situation)),
        ...findHubspotReadProblem(step, situation.context),
      ];
}

function readLocalTime(now: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? '';
  return `${read('year')}-${read('month')}-${read('day')}T${read('hour')}:${read('minute')}`;
}

function findWaitProblems({ until }: StepOf<'wait'>, { definition, context }: Situation) {
  if (until.kind === 'duration') {
    return when(
      until.unit === 'days' && until.amount > maximumWaitDays,
      save('until', `Wait ${maximumWaitDays} days at most`),
    );
  }
  return when(
    until.kind === 'date' &&
      isTimeZone(definition.timeZone) &&
      `${until.date}T${until.time}` <= readLocalTime(context.now, definition.timeZone),
    save('until', "Choose a day that hasn't passed"),
  );
}

function findAudienceProblems({ audienceId }: StepOf<'add_to_audience'>, { context }: Situation) {
  const audience = context.audiences.find(({ id }) => id === audienceId);
  if (audience === undefined) {
    return [save('audienceId', 'Choose an audience')];
  }
  return audience.platforms
    .flatMap(({ platform, state }) => findAccountProblem(platform, state))
    .slice(0, 1);
}

function findHubspotProblems({ mapping }: StepOf<'send_to_hubspot'>, situation: Situation) {
  const properties = mapping.map(({ property }) => property);
  return [
    ...when(!properties.includes('email'), save('mapping.email', 'Choose what goes in Email')),
    ...mapping.flatMap(({ property, label, source, fixed }, index) => [
      ...when(
        (source === null && !fixed) || properties.indexOf(property) !== index,
        save(`mapping.${property}`, `Choose what goes in ${label}`),
      ),
      ...findReferenceProblem(`mapping.${property}`, source, situation),
    ]),
    ...findAccountProblem('hubspot', situation.context.accounts.hubspot.state),
  ];
}

export function listMessageColumns(message: string) {
  return [...message.matchAll(/\{\{column:([\da-f-]{36})\}\}/gi)].flatMap(([, columnId]) =>
    columnId === undefined ? [] : [columnId],
  );
}

function findSlackProblems({ channel, message }: StepOf<'post_to_slack'>, situation: Situation) {
  return [
    ...when(channel === null, save('channel', 'Choose a channel')),
    ...when(message.trim() === '', save('message', 'Write a message')),
    ...listMessageColumns(message)
      .flatMap((columnId) =>
        findReferenceProblem('message', { kind: 'column', columnId }, situation),
      )
      .slice(0, 1),
    ...findAccountProblem('slack', situation.context.accounts.slack.state),
  ];
}

function isIpLiteral(host: string) {
  return host.startsWith('[') || /^\d+(\.\d+){3}$/.test(host);
}

function isWebhookAddress(value: string, allowsPrivate: boolean) {
  if (!URL.canParse(value)) {
    return false;
  }
  const { protocol, username, password, hostname } = new URL(value);
  const isPublic = protocol === 'https:' && !isIpLiteral(hostname);
  return (
    username === '' &&
    password === '' &&
    (isPublic || (allowsPrivate && /^https?:$/.test(protocol)))
  );
}

function findWebhookProblems({ url }: StepOf<'call_webhook'>, { context }: Situation) {
  const { setUp, allowsPrivate } = context.webhooks;
  return [
    ...when(
      !isWebhookAddress(url, allowsPrivate),
      save('url', 'Enter an address that starts with https://'),
    ),
    ...when(!setUp, {
      field: 'account',
      blocks: 'use',
      message: "Webhooks aren't set up on this server",
    }),
  ];
}

function findListProblems({ action, sheetId }: StepOf<'change_list'>, situation: Situation) {
  const list = situation.context.lists.find(({ id }) => id === sheetId);
  if (list === undefined || list.live) {
    return [save('sheetId', 'Choose a list')];
  }
  return when(
    action === 'add' && sheetId === situation.definition.start?.sheetId,
    save('sheetId', 'Leads are already in this list'),
  );
}

const sendingSteps: readonly WorkflowStep['type'][] = [
  'add_to_audience',
  'send_to_hubspot',
  'post_to_slack',
  'call_webhook',
];

export function findSampleProblem(step: WorkflowStep, { isSample }: WorkflowContext) {
  return [
    ...when(isSample && sendingSteps.includes(step.type), {
      field: 'account',
      blocks: 'use',
      message: "Sample data can't be sent anywhere",
    }),
    ...when(isSample && asksHubspot(step), {
      field: 'account',
      blocks: 'use',
      message: "Sample data can't be looked up in HubSpot",
    }),
  ];
}

export function findStepProblems(step: WorkflowStep, situation: Situation): Finding[] {
  switch (step.type) {
    case 'if_else':
      return findIfElseProblems(step, situation);
    case 'find':
      return findLookupProblems(step, situation);
    case 'wait':
      return findWaitProblems(step, situation);
    case 'add_to_audience':
      return findAudienceProblems(step, situation);
    case 'send_to_hubspot':
      return findHubspotProblems(step, situation);
    case 'post_to_slack':
      return findSlackProblems(step, situation);
    case 'call_webhook':
      return findWebhookProblems(step, situation);
    case 'change_list':
      return findListProblems(step, situation);
  }
}
