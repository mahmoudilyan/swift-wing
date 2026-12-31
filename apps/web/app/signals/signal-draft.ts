import {
  defaultMonthlyLimitMicros,
  defaultRestDays,
  defaultSignalsPerDay,
  findTechnologyName,
  formatCreditCount,
  formatCredits,
  formatDollars,
  maximumMonthlyLimitMicros,
  microsPerCredit,
  previewSignalSchema,
  signalActionSchema,
  signalActionTypes,
  signalPriceMicros,
  signalWatches,
  technologySchema,
  toMicros,
  trackedSignalInputSchema,
} from '@swift-wing/shared';
import type {
  PreviewSignal,
  SignalAction,
  SignalActionType,
  SignalKind,
  SignalOptions,
  SignalPreview,
  SignalSettings,
  TrackedSignal,
  TrackedSignalInput,
} from '@swift-wing/shared';
import { describeStart } from './describe-preview.ts';

type Settings<Kind extends SignalKind> = Extract<SignalSettings, { kind: Kind }>;
export type WatchedChange = Settings<'technology_changed'>['change'];

export type SignalDraft = {
  kind: SignalKind;
  siteId: string | null;
  pathContains: string;
  times: number | null;
  withinDays: number | null;
  listId: string | null;
  technologies: readonly string[];
  change: WatchedChange;
  words: readonly string[];
  lookIn: Settings<'job_posted'>['lookIn'];
  roundSize: 'any' | 'from';
  amountFrom: number | null;
  meetingChange: Settings<'meeting'>['change'];
  leaveOutSheetIds: readonly string[];
  leaveOutCustomers: boolean;
  restDays: number | null;
  mostPerDay: number | null;
  creditsPerMonth: number | null;
  chosen: readonly SignalActionType[];
  channel: Extract<SignalAction, { type: 'post_to_slack' }>['channel'] | null;
  url: string;
  audienceId: string | null;
  workflowId: string | null;
  name: string | null;
};

const emptyDraft: Omit<SignalDraft, 'kind'> = {
  siteId: null,
  pathContains: '',
  times: 2,
  withinDays: 7,
  listId: null,
  technologies: [],
  change: 'started',
  words: [],
  lookIn: 'title',
  roundSize: 'any',
  amountFrom: null,
  meetingChange: 'booked',
  leaveOutSheetIds: [],
  leaveOutCustomers: false,
  restDays: defaultRestDays,
  mostPerDay: defaultSignalsPerDay,
  creditsPerMonth: defaultMonthlyLimitMicros / microsPerCredit,
  chosen: [],
  channel: null,
  url: '',
  audienceId: null,
  workflowId: null,
  name: null,
};

export function listReceivers(kind: SignalKind, lists: SignalOptions['lists']) {
  return signalWatches[kind] === 'list' ? lists : lists.filter(({ live }) => !live);
}

function pickOnly(items: readonly { id: string }[]) {
  const [first, ...others] = items;
  return first !== undefined && others.length === 0 ? first.id : null;
}

export function startSignalDraft(
  kind: SignalKind,
  { lists, sites }: Pick<SignalOptions, 'lists' | 'sites'>,
): SignalDraft {
  return {
    ...emptyDraft,
    kind,
    siteId: pickOnly(sites),
    listId: pickOnly(listReceivers(kind, lists)),
    pathContains: kind === 'page_viewed' ? '/pricing' : '',
  };
}

function readSettings(settings: SignalSettings): Partial<SignalDraft> {
  switch (settings.kind) {
    case 'page_viewed':
      return {
        siteId: settings.siteId,
        pathContains: settings.pathContains,
        times: settings.times,
        withinDays: settings.withinDays,
      };
    case 'form_sent':
      return { siteId: settings.siteId, pathContains: settings.pathContains };
    case 'technology_changed':
      return { technologies: settings.technologies, change: settings.change };
    case 'job_posted':
      return { words: settings.words, lookIn: settings.lookIn };
    case 'funding_raised':
      return {
        roundSize: settings.amountFrom === null ? 'any' : 'from',
        amountFrom: settings.amountFrom,
      };
    case 'meeting':
      return { meetingChange: settings.change };
  }
}

function readAction(action: SignalAction): Partial<SignalDraft> {
  switch (action.type) {
    case 'post_to_slack':
      return { channel: action.channel };
    case 'call_webhook':
      return { url: action.url };
    case 'add_to_audience':
      return { audienceId: action.audienceId };
    case 'start_workflow':
      return { workflowId: action.workflowId };
    default:
      return {};
  }
}

function keepKnown(id: string | null, items: readonly { id: string }[]) {
  return items.some((item) => item.id === id) ? id : null;
}

export function readSignalDraft(
  signal: TrackedSignal,
  { lists, sites }: Pick<SignalOptions, 'lists' | 'sites'>,
): SignalDraft {
  const { actions, kind, leaveOutSheetIds, monthlyLimitMicros, mostPerDay } = signal;
  const { leaveOutCustomers, name, restDays, settings, sheetId } = signal;
  const { siteId = null, ...rules } = readSettings(settings);
  return {
    ...emptyDraft,
    kind,
    siteId: keepKnown(siteId, sites),
    listId: keepKnown(sheetId, lists),
    leaveOutSheetIds,
    leaveOutCustomers,
    restDays,
    mostPerDay,
    creditsPerMonth: monthlyLimitMicros === null ? null : monthlyLimitMicros / microsPerCredit,
    name,
    chosen: actions.map(({ type }) => type),
    ...rules,
    ...actions.reduce<Partial<SignalDraft>>(
      (parts, action) => ({ ...parts, ...readAction(action) }),
      {},
    ),
  };
}

export function relaxDraft({
  relaxed: { leaveOutSheetIds, settings },
}: NonNullable<SignalPreview['shutOut']>): Partial<SignalDraft> {
  return { ...readSettings(settings), leaveOutSheetIds };
}

function describeOften({ times, withinDays }: SignalDraft) {
  if (times === null || times < 2 || withinDays === null) {
    return '';
  }
  const days = withinDays === 1 ? 'a day' : `${String(withinDays)} days`;
  return `, ${times === 2 ? 'twice' : `${String(times)} times`} in ${days}`;
}

function namePage(path: string) {
  const words = path
    .trim()
    .replace(/^\/+|\/+$/gu, '')
    .replace(/[-_/]+/gu, ' ');
  return words === '' ? 'Any page' : `${words.charAt(0).toUpperCase()}${words.slice(1)} page`;
}

const changeNames: Record<WatchedChange, string> = {
  started: 'Starts using',
  stopped: 'Stops using',
  any: 'Starts or stops using',
};

const meetingNames: Record<SignalDraft['meetingChange'], string> = {
  booked: 'Books a meeting',
  cancelled: 'Cancels a meeting',
  any: 'Books or cancels a meeting',
};

function nameAnyOf(texts: readonly string[], none: string) {
  const [first = none, ...others] = texts;
  return others.length === 0 ? first : `${first} or ${String(others.length)} more`;
}

function nameRounds({ amountFrom, roundSize }: SignalDraft) {
  return roundSize === 'any' || amountFrom === null
    ? 'Raises money'
    : `Raises ${formatDollars(amountFrom)} or more`;
}

export function suggestName(draft: SignalDraft) {
  const { change, kind, meetingChange, technologies, words } = draft;
  const path = draft.pathContains.trim();
  switch (kind) {
    case 'page_viewed':
      return `${namePage(path)}${describeOften(draft)}`;
    case 'form_sent':
      return path === '' ? 'Sends a form' : `Sends a form on ${path}`;
    case 'technology_changed':
      return `${changeNames[change]} ${nameAnyOf(technologies.map(findTechnologyName), 'a tool')}`;
    case 'job_posted':
      return `Hires for ${nameAnyOf(words, 'a role')}`;
    case 'funding_raised':
      return nameRounds(draft);
    case 'meeting':
      return meetingNames[meetingChange];
  }
}

const signalFields = [
  'siteId',
  'pathContains',
  'times',
  'withinDays',
  'listId',
  'technologies',
  'words',
  'amountFrom',
  'restDays',
  'mostPerDay',
  'creditsPerMonth',
  'name',
  ...signalActionTypes,
] as const;
export type SignalField = (typeof signalFields)[number];
export type SignalErrors = Partial<Record<SignalField, string>>;

function writeSettings(draft: SignalDraft) {
  const { change, kind, listId, pathContains, siteId, technologies, times, withinDays } = draft;
  const { amountFrom, lookIn, meetingChange, roundSize, words } = draft;
  switch (kind) {
    case 'page_viewed':
      return { kind, siteId, pathContains, times, withinDays };
    case 'form_sent':
      return { kind, siteId, pathContains };
    case 'technology_changed':
      return {
        kind,
        sheetId: listId,
        technologies: technologies.filter((slug) => technologySchema.safeParse(slug).success),
        change,
      };
    case 'job_posted':
      return { kind, sheetId: listId, words, lookIn };
    case 'funding_raised':
      return {
        ...{ kind, sheetId: listId },
        amountFrom: roundSize === 'any' ? null : (amountFrom ?? undefined),
      };
    case 'meeting':
      return { kind, change: meetingChange };
  }
}

function writeAction(type: SignalActionType, draft: SignalDraft) {
  switch (type) {
    case 'post_to_slack':
      return { type, channel: draft.channel };
    case 'call_webhook':
      return { type, url: draft.url };
    case 'add_to_audience':
      return { type, audienceId: draft.audienceId };
    case 'start_workflow':
      return { type, workflowId: draft.workflowId };
    default:
      return { type };
  }
}

const messages: Record<Exclude<SignalField, 'creditsPerMonth'>, string> = {
  siteId: 'Choose a website.',
  pathContains: 'Use a shorter part of the address.',
  times: 'Enter 1 to 50 visits.',
  withinDays: 'Enter 1 to 30 days.',
  listId: 'Choose a list.',
  technologies: 'Choose 1 to 20 tools.',
  words: 'Enter 1 to 20 job titles or words.',
  amountFrom: 'Enter an amount in US dollars.',
  restDays: 'Enter 0 to 90 days.',
  mostPerDay: 'Enter 1 to 1,000 companies.',
  name: 'Enter a name.',
  find_email: 'This step is not complete.',
  find_phone: 'This step is not complete.',
  post_to_slack: 'Choose a channel.',
  send_to_hubspot: 'This step is not complete.',
  call_webhook: 'Enter an address that starts with https://.',
  add_to_audience: 'Choose an audience.',
  start_workflow: 'Choose a workflow.',
};

function describeProblem(field: SignalField, kind: SignalKind) {
  if (field !== 'creditsPerMonth') {
    return messages[field];
  }
  const least = formatCreditCount(signalPriceMicros[kind]);
  return `Enter ${least} to ${formatCredits(maximumMonthlyLimitMicros)}.`;
}

const shownNames = new Map<PropertyKey | undefined, SignalField>([
  ['sheetId', 'listId'],
  ['monthlyLimitMicros', 'creditsPerMonth'],
]);

function findField(path: readonly PropertyKey[], chosen: readonly SignalActionType[]) {
  const [start, part] = path;
  if (start === 'actions') {
    return typeof part === 'number' ? chosen[part] : undefined;
  }
  const name = start === 'settings' ? part : start;
  const shown = shownNames.get(name) ?? name;
  return signalFields.find((field) => field === shown);
}

function writeRules(draft: SignalDraft) {
  return {
    sheetId: draft.listId,
    settings: writeSettings(draft),
    restDays: draft.restDays,
    mostPerDay: draft.mostPerDay,
    monthlyLimitMicros: draft.creditsPerMonth === null ? null : toMicros(draft.creditsPerMonth),
    leaveOutSheetIds: draft.leaveOutSheetIds,
    leaveOutCustomers: draft.leaveOutCustomers,
  };
}

function listChosen({ chosen }: SignalDraft) {
  return signalActionTypes.filter((type) => chosen.includes(type));
}

export type CheckedDraft = { input: TrackedSignalInput | undefined; errors: SignalErrors };

export function checkDraft(draft: SignalDraft): CheckedDraft {
  const chosen = listChosen(draft);
  const { data, error } = trackedSignalInputSchema.safeParse({
    ...writeRules(draft),
    name: draft.name ?? suggestName(draft),
    actions: chosen.map((type) => writeAction(type, draft)),
  });
  const errors: SignalErrors = {};
  for (const { path } of error?.issues ?? []) {
    const field = findField(path, chosen);
    if (field !== undefined) {
      errors[field] = describeProblem(field, draft.kind);
    }
  }
  return { input: data, errors };
}

export function readPreviewRequest(draft: SignalDraft): PreviewSignal | undefined {
  if (describeStart(draft.kind) !== undefined) {
    return undefined;
  }
  return previewSignalSchema.safeParse({
    ...writeRules(draft),
    actions: listChosen(draft).flatMap(
      (type) => signalActionSchema.safeParse(writeAction(type, draft)).data ?? [],
    ),
  }).data;
}
