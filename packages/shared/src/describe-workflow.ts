import { formatCreditCount } from './credits.ts';
import { isAboutHubspot } from './hubspot-records.ts';
import type { LookupOutput } from './lead-fields.ts';
import { workflowFieldLabels } from './workflow-definition.ts';
import type {
  IfElseStep,
  LeafStep,
  WorkflowRuleField,
  WorkflowRule,
  WorkflowStart,
  WorkflowStep,
} from './workflow-definition.ts';
import type { WorkflowBranch } from './workflow-tree.ts';

export type WorkflowNames = {
  lists: readonly {
    id: string;
    name: string;
    columns?: readonly { id: string; name: string }[];
  }[];
  audiences?: readonly { id: string; name: string }[];
  signals?: readonly { id: string; name: string }[];
  find?: Partial<Record<LookupOutput, { priceMicros: number; exact: boolean }>>;
};
export type StepDescription = { name: string; note: string };

type StepOf<Type extends LeafStep['type']> = Extract<LeafStep, { type: Type }>;
type ScheduleStart = Extract<WorkflowStart, { type: 'schedule' }>;

const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const outputNames: Record<LookupOutput, string> = {
  work_email: 'work email',
  phone_number: 'phone',
  company_domain: 'company domain',
  job_title: 'job title',
};
const startNames: Record<WorkflowStart['type'], string> = {
  lead_joins_list: 'When a lead joins a list',
  value_found: 'When a value is found',
  lookup_finds_nothing: 'When a lookup finds nothing',
  schedule: 'On a schedule',
  by_hand: 'By hand',
  signal_happens: 'When a signal comes in',
};
const deletedList = 'a deleted list';

export function capitalise(value: string) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export function withArticle(value: string) {
  return `${/^[aeiou]/i.test(value) ? 'an' : 'a'} ${value}`;
}

function lowerLabel(label: string) {
  return /^[A-Z][a-z]+( |$)/.test(label) ? label.charAt(0).toLowerCase() + label.slice(1) : label;
}

function nameOfWeekday(weekday: number) {
  return weekdays[weekday - 1] ?? '';
}

function findName(items: readonly { id: string; name: string }[] | undefined, id: string | null) {
  return items?.find((item) => item.id === id)?.name;
}

function nameSignal(signalId: string | null, { signals }: Pick<WorkflowNames, 'signals'>) {
  return signalId === null ? 'Any signal' : (findName(signals, signalId) ?? 'A deleted signal');
}

function nameList(sheetId: string | null, lists: WorkflowNames['lists']) {
  return sheetId === null ? 'any list' : (findName(lists, sheetId) ?? deletedList);
}

function describeRepeat({ every, time }: Pick<ScheduleStart, 'every' | 'time'>) {
  if (every.unit === 'day') {
    return `Every day at ${time}`;
  }
  if (every.unit === 'week') {
    return `Every ${nameOfWeekday(every.weekday)} at ${time}`;
  }
  return every.day === 'last'
    ? `The last day of every month at ${time}`
    : `Day ${String(every.day)} of every month at ${time}`;
}

export function describeStart(start: WorkflowStart, names: WorkflowNames): StepDescription {
  const listOrAny = nameList(start.sheetId, names.lists);
  const describeNote = () => {
    switch (start.type) {
      case 'lead_joins_list':
        return start.sheetId === null ? '' : listOrAny;
      case 'value_found':
      case 'lookup_finds_nothing':
        return `${capitalise(outputNames[start.output])}, ${listOrAny}`;
      case 'schedule':
        return start.sheetId === null
          ? describeRepeat(start)
          : `${describeRepeat(start)}, ${listOrAny}`;
      case 'by_hand':
        return `From ${listOrAny}`;
      case 'signal_happens':
        return nameSignal(start.signalId, names);
    }
  };
  return { name: startNames[start.type], note: describeNote() };
}

function describeOutput(output: LookupOutput, verifiedOnly = false) {
  return capitalise(withArticle(`${verifiedOnly ? 'verified ' : ''}${outputNames[output]}`));
}

export function describeStartsWhen(
  start: WorkflowStart | null,
  names: Pick<WorkflowNames, 'lists' | 'signals'>,
) {
  if (start === null) {
    return '';
  }
  const list = nameList(start.sheetId, names.lists);
  switch (start.type) {
    case 'lead_joins_list':
      return `A lead joins ${list}`;
    case 'value_found':
      return `${describeOutput(start.output, start.verifiedOnly)} is found in ${list}`;
    case 'lookup_finds_nothing':
      return `${describeOutput(start.output)} lookup finds nothing${
        start.sheetId === null ? '' : ` in ${list}`
      }`;
    case 'schedule':
      return describeRepeat(start);
    case 'by_hand':
      return 'Started by hand';
    case 'signal_happens':
      return `${nameSignal(start.signalId, names)} comes in`;
  }
}

export function describeReference(reference: WorkflowRuleField, { lists }: WorkflowNames) {
  if (reference.kind === 'hubspot') {
    return 'HubSpot';
  }
  return reference.kind === 'field'
    ? workflowFieldLabels[reference.field]
    : (lists.flatMap(({ columns = [] }) => columns).find(({ id }) => id === reference.columnId)
        ?.name ?? 'A deleted column');
}

const operatorWords: Record<WorkflowRule['operator'], string> = {
  is: 'is',
  is_not: 'is not',
  contains: 'contains',
  does_not_contain: 'does not contain',
  is_over: 'is over',
  is_under: 'is under',
};
const unmatchedWords: Record<WorkflowRule['operator'], string> = {
  is: 'is not',
  is_not: 'is',
  contains: 'does not contain',
  does_not_contain: 'contains',
  is_over: 'is not over',
  is_under: 'is not under',
};
const stateWords = {
  empty: 'empty',
  verified: 'verified',
  not_verified: 'not verified',
  known: 'known',
} as const;

function joinTexts(texts: readonly string[]) {
  return texts.length < 2
    ? texts.join('')
    : `${texts.slice(0, -1).join(', ')} or ${texts.at(-1) ?? ''}`;
}

function describeValue({ value }: WorkflowRule) {
  switch (value.kind) {
    case 'state':
      return stateWords[value.state];
    case 'text':
      return joinTexts(value.texts);
    case 'number':
      return value.number === null ? '' : String(value.number);
  }
}

function describePresence({ operator }: WorkflowRule, isMatched: boolean) {
  return (operator === 'is') === isMatched ? 'in HubSpot already' : 'not in HubSpot yet';
}

export function describeRule(rule: WorkflowRule, names: WorkflowNames, isMatched = true) {
  if (isAboutHubspot(rule)) {
    return `Is ${describePresence(rule, isMatched)}`;
  }
  const words = isMatched ? operatorWords : unmatchedWords;
  return `${describeReference(rule.field, names)} ${words[rule.operator]} ${describeValue(rule)}`;
}

function describeRuleShortly(rule: WorkflowRule, names: WorkflowNames, isMatched: boolean) {
  const { field, value, operator } = rule;
  if (isAboutHubspot(rule)) {
    return describePresence(rule, isMatched);
  }
  const label = describeReference(field, names);
  const lowered = field.kind === 'field' ? lowerLabel(label) : label;
  if (value.kind !== 'state') {
    const clause = describeRule(rule, names, isMatched);
    return lowered + clause.slice(label.length);
  }
  const isSo = (operator === 'is') === isMatched;
  if (value.state === 'empty') {
    return isSo ? `no ${lowered}` : withArticle(lowered);
  }
  return (value.state === 'verified') === isSo ? 'verified email' : 'email not verified';
}

function describeRules({ join, rules }: IfElseStep, names: WorkflowNames) {
  const [first, second] = rules;
  if (first === undefined) {
    return '';
  }
  if (second === undefined) {
    return describeRule(first, names);
  }
  return rules.length === 2
    ? capitalise(
        [first, second].map((rule) => describeRuleShortly(rule, names, true)).join(` ${join} `),
      )
    : `${describeRule(first, names)}, and ${String(rules.length - 1)} more rules`;
}

export function describeDecision(
  step: IfElseStep,
  { branch, ruleId }: { branch: WorkflowBranch; ruleId: string | null },
  names: WorkflowNames,
) {
  const rule = step.rules.find(({ id }) => id === ruleId);
  if (rule === undefined) {
    return '';
  }
  const isMatched = branch === 'yes';
  const { state = 'empty' } = rule.value.kind === 'state' ? rule.value : {};
  if (state === 'verified' || state === 'not_verified') {
    const isVerified = ((rule.operator === 'is') === isMatched) === (state === 'verified');
    return isVerified ? 'Verified' : 'Not verified';
  }
  return capitalise(describeRuleShortly(rule, names, isMatched));
}

function describeWait({ until }: StepOf<'wait'>) {
  if (until.kind === 'duration') {
    const unit = until.amount === 1 ? until.unit.slice(0, -1) : until.unit;
    return `For ${String(until.amount)} ${unit}`;
  }
  if (until.kind === 'weekday') {
    return `Until ${nameOfWeekday(until.weekday)} at ${until.time}`;
  }
  const date = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'long',
  }).format(Date.parse(`${until.date}T00:00:00Z`));
  return `Until ${date} at ${until.time}`;
}

export function formatLeadPrice({ priceMicros, exact }: { priceMicros: number; exact: boolean }) {
  const count = formatCreditCount(priceMicros, 'most');
  const price = `${count} ${count === '1' ? 'credit' : 'credits'} a lead`;
  return exact ? price : `Up to ${price}`;
}

export function readHost(url: string) {
  return URL.canParse(url) ? new URL(url).hostname : '';
}

function describeFind({ output }: StepOf<'find'>, { find }: WorkflowNames): StepDescription {
  const price = find?.[output];
  return {
    name: `Find ${outputNames[output]}`,
    note: price === undefined ? '' : formatLeadPrice(price),
  };
}

function describeListChange(
  { action, sheetId }: StepOf<'change_list'>,
  { lists }: WorkflowNames,
): StepDescription {
  return {
    name: action === 'add' ? 'Add to list' : 'Take out of list',
    note: findName(lists, sheetId) ?? '',
  };
}

function describeAudience(
  { audienceId }: StepOf<'add_to_audience'>,
  { audiences }: WorkflowNames,
): StepDescription {
  return { name: 'Add to ad audience', note: findName(audiences, audienceId) ?? '' };
}

function describeSlack({ channel }: StepOf<'post_to_slack'>): StepDescription {
  return { name: 'Post to Slack', note: channel === null ? '' : `#${channel.name}` };
}

export function describeStep(step: WorkflowStep, names: WorkflowNames): StepDescription {
  switch (step.type) {
    case 'if_else':
      return { name: 'If / else', note: describeRules(step, names) };
    case 'find':
      return describeFind(step, names);
    case 'wait':
      return { name: 'Wait', note: describeWait(step) };
    case 'add_to_audience':
      return describeAudience(step, names);
    case 'send_to_hubspot':
      return { name: 'Send to HubSpot', note: 'Create or update a contact' };
    case 'post_to_slack':
      return describeSlack(step);
    case 'call_webhook':
      return { name: 'Call a webhook', note: readHost(step.url) };
    case 'change_list':
      return describeListChange(step, names);
  }
}
