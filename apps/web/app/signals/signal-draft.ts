import {
  defaultRestDays,
  defaultSignalsPerDay,
  findTechnologyName,
  previewSignalSchema,
  signalActionSchema,
  signalActionTypes,
  technologySchema,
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

export type WatchedChange = Extract<SignalSettings, { kind: 'technology_changed' }>['change'];

export type SignalDraft = {
  kind: SignalKind;
  siteId: string | null;
  pathContains: string;
  times: number | null;
  withinDays: number | null;
  listId: string | null;
  technologies: readonly string[];
  change: WatchedChange;
  leaveOutSheetIds: readonly string[];
  restDays: number | null;
  mostPerDay: number | null;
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
  leaveOutSheetIds: [],
  restDays: defaultRestDays,
  mostPerDay: defaultSignalsPerDay,
  chosen: [],
  channel: null,
  url: '',
  audienceId: null,
  workflowId: null,
  name: null,
};

export function listReceivers(kind: SignalKind, lists: SignalOptions['lists']) {
  return kind === 'technology_changed' ? lists : lists.filter(({ live }) => !live);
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
  const { actions, kind, leaveOutSheetIds, mostPerDay, name, restDays, settings, sheetId } = signal;
  const { siteId = null, ...rules } = readSettings(settings);
  return {
    ...emptyDraft,
    kind,
    siteId: keepKnown(siteId, sites),
    listId: keepKnown(sheetId, lists),
    leaveOutSheetIds,
    restDays,
    mostPerDay,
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

export function suggestName(draft: SignalDraft) {
  if (draft.kind === 'page_viewed') {
    return `${namePage(draft.pathContains)}${describeOften(draft)}`;
  }
  if (draft.kind === 'form_sent') {
    const path = draft.pathContains.trim();
    return path === '' ? 'Sends a form' : `Sends a form on ${path}`;
  }
  const [first, ...others] = draft.technologies.map(findTechnologyName);
  const tools = first ?? 'a tool';
  const more = others.length === 0 ? '' : ` or ${String(others.length)} more`;
  return `${changeNames[draft.change]} ${tools}${more}`;
}

const signalFields = [
  'siteId',
  'pathContains',
  'times',
  'withinDays',
  'listId',
  'technologies',
  'restDays',
  'mostPerDay',
  'name',
  ...signalActionTypes,
] as const;
export type SignalField = (typeof signalFields)[number];
export type SignalErrors = Partial<Record<SignalField, string>>;

function writeSettings(draft: SignalDraft) {
  const { change, kind, listId, pathContains, siteId, technologies, times, withinDays } = draft;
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

const messages: Record<SignalField, string> = {
  siteId: 'Choose a website.',
  pathContains: 'Use a shorter part of the address.',
  times: 'Enter 1 to 50 visits.',
  withinDays: 'Enter 1 to 30 days.',
  listId: 'Choose a list.',
  technologies: 'Choose 1 to 20 tools.',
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

function findField(path: readonly PropertyKey[], chosen: readonly SignalActionType[]) {
  const [start, part] = path;
  if (start === 'actions') {
    return typeof part === 'number' ? chosen[part] : undefined;
  }
  const name = start === 'settings' ? part : start;
  return signalFields.find((field) => field === (name === 'sheetId' ? 'listId' : name));
}

function writeRules(draft: SignalDraft) {
  return {
    sheetId: draft.listId,
    settings: writeSettings(draft),
    restDays: draft.restDays,
    mostPerDay: draft.mostPerDay,
    leaveOutSheetIds: draft.leaveOutSheetIds,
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
      errors[field] = messages[field];
    }
  }
  return { input: data, errors };
}

export function readPreviewRequest(draft: SignalDraft): PreviewSignal | undefined {
  return previewSignalSchema.safeParse({
    ...writeRules(draft),
    actions: listChosen(draft).flatMap(
      (type) => signalActionSchema.safeParse(writeAction(type, draft)).data ?? [],
    ),
  }).data;
}
