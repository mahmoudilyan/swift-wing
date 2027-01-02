import {
  adPlatforms,
  countriesMissing,
  findAudienceProblems,
  longestAudienceName,
} from '@swift-wing/shared';
import type {
  AdPlatform,
  AudienceDetail,
  AudienceInput,
  AudienceMatch,
  AudienceOptions,
  AudienceProblem,
  Estimate,
  PlatformConnection,
} from '@swift-wing/shared';

type Consent = {
  listId: string | null;
  platforms: readonly AdPlatform[];
  match: AudienceMatch;
};

export type AudienceDraft = {
  listId: string | null;
  name: string | null;
  platforms: Partial<Record<AdPlatform, boolean>>;
  match: Partial<AudienceMatch>;
  permission: Consent | null;
  googlePermission: Consent | null;
  companyCountries: readonly string[];
};

export type DraftContext = {
  accounts: readonly PlatformConnection[];
  lists: AudienceOptions['lists'];
  names: readonly string[];
  kept: readonly AdPlatform[] | null;
  companyCountries: readonly string[] | null;
  withPhone: number;
};

export type AudienceField = AudienceProblem['field'] | 'companyCountries' | 'list' | 'name';
export type AudienceErrors = Partial<Record<AudienceField, string>>;
const audienceFields = [
  'list',
  'platforms',
  'match',
  'companyCountries',
  'permission',
  'googlePermission',
  'name',
] as const satisfies readonly AudienceField[];

export function startDraft(listId: string | null): AudienceDraft {
  return {
    listId,
    name: null,
    platforms: {},
    match: {},
    permission: null,
    googlePermission: null,
    companyCountries: [],
  };
}

export function listKeptPlatforms(targets: AudienceDetail['targets']) {
  return targets.filter(({ isRemoved }) => !isRemoved).map(({ platform }) => platform);
}

export function readDraft({ list, match, name, targets }: AudienceDetail): AudienceDraft {
  const listId = list?.id ?? null;
  const consent = { listId, match, platforms: listKeptPlatforms(targets) };
  return {
    listId,
    name,
    platforms: {},
    match,
    permission: consent,
    googlePermission: consent.platforms.includes('google_ads') ? consent : null,
    companyCountries: [],
  };
}

function choosePlatforms({ platforms }: AudienceDraft, { accounts, kept }: DraftContext) {
  return adPlatforms.filter((platform) => {
    const isKept = kept?.includes(platform) === true;
    const isConnected = accounts.some(
      (account) => account.platform === platform && account.state === 'connected',
    );
    const isChosen = platforms[platform] ?? (kept === null ? isConnected : isKept);
    return isChosen && (isConnected || isKept);
  });
}

function chooseMatch(
  { match }: AudienceDraft,
  platforms: readonly AdPlatform[],
  withPhone: number,
) {
  const canUsePhone = platforms.some((platform) => platform !== 'linkedin');
  return {
    name: match.name ?? platforms.includes('linkedin'),
    email: match.email ?? true,
    phone: match.phone ?? (withPhone > 0 && canUsePhone),
  };
}

function includesAll<Value>(wider: readonly Value[], narrower: readonly Value[]) {
  return narrower.every((value) => wider.includes(value));
}

function covers(consent: Consent | null, wanted: Consent, isNew: boolean) {
  if (consent?.listId !== wanted.listId || !includesAll(consent.platforms, wanted.platforms)) {
    return false;
  }
  return isNew
    ? includesAll(wanted.platforms, consent.platforms)
    : (!wanted.match.name || consent.match.name) &&
        (!wanted.match.email || consent.match.email) &&
        (!wanted.match.phone || consent.match.phone);
}

export function suggestName(name: string, taken: readonly string[]) {
  const used = new Set(taken.map((other) => other.toLocaleLowerCase()));
  let suggestion = name.slice(0, longestAudienceName).trim();
  for (let number = 2; used.has(suggestion.toLocaleLowerCase()); number += 1) {
    const end = ` ${number}`;
    suggestion = `${name.slice(0, longestAudienceName - end.length).trim()}${end}`;
  }
  return suggestion;
}

export type AudienceValues = AudienceInput & { listId: string | null };

export function readValues(draft: AudienceDraft, context: DraftContext): AudienceValues {
  const platforms = choosePlatforms(draft, context);
  const match = chooseMatch(draft, platforms, context.withPhone);
  const list = context.lists.find(({ id }) => id === draft.listId);
  const wanted = { listId: draft.listId, platforms, match };
  const isNew = context.kept === null;
  return {
    ...wanted,
    name: draft.name ?? (list === undefined ? '' : suggestName(list.name, context.names)),
    hasPermission: covers(draft.permission, wanted, isNew),
    hasGooglePermission: covers(draft.googlePermission, wanted, isNew),
    ...(context.companyCountries === null && { companyCountries: [...draft.companyCountries] }),
  };
}

function checkName(name: string, names: readonly string[]) {
  const trimmed = name.trim();
  if (trimmed === '') {
    return 'Give the audience a name.';
  }
  if (trimmed.length > longestAudienceName) {
    return `Use ${longestAudienceName} characters or fewer.`;
  }
  const isTaken = names.some((other) => other.toLocaleLowerCase() === trimmed.toLocaleLowerCase());
  return isTaken ? 'You already have an audience with this name.' : undefined;
}

export function checkValues(values: AudienceValues, names: readonly string[]): AudienceErrors {
  const errors: AudienceErrors = {};
  if (values.listId === null) {
    errors.list = 'Choose a list.';
  }
  for (const { field, message } of findAudienceProblems(values)) {
    errors[field] = [errors[field], message].filter(Boolean).join(' ');
  }
  if (values.companyCountries?.length === 0) {
    errors.companyCountries = countriesMissing;
  }
  const nameError = checkName(values.name, names);
  return nameError === undefined ? errors : { ...errors, name: nameError };
}

export function isAudienceField(field: string | undefined): field is AudienceField {
  return audienceFields.some((known) => known === field);
}

export function findNobody(estimate: Estimate | undefined) {
  return estimate !== undefined && estimate.withEmail + estimate.withPhone === 0;
}
