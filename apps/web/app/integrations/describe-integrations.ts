import { platformLabels, platforms } from '@swift-wing/shared';
import type {
  IntegrationActivity,
  IntegrationName,
  IntegrationSite,
  Integrations,
  IntegrationUse,
  Platform,
  PlatformConnection,
} from '@swift-wing/shared';
import type { BadgeStatus, IconName, LogoName } from '@swift-wing/ui';
import {
  connectNotes,
  describeSignedOut,
  findSignInEnd,
  notSetUp,
} from '../connect/describe-accounts.ts';
import { platformLogos } from '../connect/platform-logos.ts';
import { describeAge, describeLongDay } from '../describe-time.ts';
import type { Moments } from '../describe-time.ts';
import { formatCount, formatNumber } from '../format-count.ts';
import { countUses, describeUses } from './integration-uses.ts';

export type IntegrationState = { status: BadgeStatus; words: string };
type Mark = { logo: LogoName; icon?: never } | { icon: IconName; logo?: never };

type RowWords = { note: string; isFailed?: boolean; isLocked?: boolean; state?: IntegrationState };

export type IntegrationRow = Mark &
  RowWords & {
    slug: string;
    name: string;
    words: string;
    account?: PlatformConnection;
    action?: { words: string; label: string };
    address: string | null;
  };

export type IntegrationGroup = { title: string; note: string; rows: IntegrationRow[] };

export type LoadedIntegrations = Integrations & { accounts: readonly PlatformConnection[] };

const silentAfterMs = 48 * 60 * 60_000;
export const integrationsAddress = '/settings/integrations';
export const scriptAddress = '/settings/website-script';

const platformSlugs: Record<Platform, string> = {
  linkedin: 'linkedin',
  meta: 'meta',
  google_ads: 'google-ads',
  hubspot: 'hubspot',
  slack: 'slack',
  calendly: 'calendly',
};

export function findPlatform(slug: string | undefined) {
  return platforms.find((platform) => platformSlugs[platform] === slug);
}

export function pickUses(uses: readonly IntegrationUse[], name: IntegrationName) {
  return uses.filter(({ integration }) => integration === name);
}

export function pickActivity(activity: readonly IntegrationActivity[], name: IntegrationName) {
  return activity.find(({ integration }) => integration === name);
}

function describeAccount(
  account: PlatformConnection,
  uses: readonly IntegrationUse[],
  moments: Moments,
): RowWords {
  const { connection, platform, state } = account;
  switch (state) {
    case 'not_set_up':
      return { note: notSetUp, isLocked: true };
    case 'not_connected':
      return { note: connectNotes[platform] };
    case 'signed_out':
      return { note: describeSignedOut(account, moments), isFailed: true };
    case 'connected': {
      const endsAt = findSignInEnd(account, moments);
      const use = uses.length === 0 ? 'Not used yet' : countUses(uses);
      return {
        note:
          endsAt === null
            ? `${connection?.accountName ?? ''}. ${use}`
            : `Signs you out on ${describeLongDay(endsAt, moments)}`,
        state: { status: 'done', words: 'Connected' },
      };
    }
  }
}

function writeAccountRow(
  { accounts, uses }: LoadedIntegrations,
  platform: Platform,
  moments: Moments,
): IntegrationRow[] {
  const slug = platformSlugs[platform];
  return accounts
    .filter((account) => account.platform === platform)
    .map((account) => ({
      ...describeAccount(account, pickUses(uses, platform), moments),
      slug,
      name: platformLabels[platform],
      words: connectNotes[platform],
      logo: platformLogos[platform],
      account,
      address: account.connection === null ? null : `${integrationsAddress}/${slug}`,
    }));
}

function lowerFirst(text: string) {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

function describeSites(sites: readonly IntegrationSite[], { now, timeZone }: Moments): RowWords {
  const visits = sites.flatMap(({ lastVisitAt }) => lastVisitAt ?? []).toSorted();
  const last = visits.at(-1);
  const [only] = sites;
  const name = sites.length === 1 ? (only?.domain ?? '') : formatCount(sites.length, 'website');
  if (last === undefined) {
    return {
      note: `${name}, waiting for the first visit`,
      state: { status: 'queued', words: 'Waiting' },
    };
  }
  const note = `${name}, last visit ${lowerFirst(describeAge(last, { now, timeZone }))}`;
  const isSilent = now.getTime() - Date.parse(last) > silentAfterMs;
  return isSilent
    ? { note, isFailed: true, state: { status: 'failed', words: 'No visits' } }
    : { note, state: { status: 'done', words: 'Live' } };
}

function writeScriptRow({ sites }: LoadedIntegrations, moments: Moments): IntegrationRow {
  const isMissing = sites.length === 0;
  return {
    ...(isMissing
      ? { note: 'Tells you which companies visit, and who sends a form' }
      : describeSites(sites, moments)),
    slug: 'website-script',
    name: 'Website script',
    words: 'visits page form tracking pixel',
    icon: 'website',
    address: scriptAddress,
    ...(isMissing ? { action: { words: 'Set it up', label: 'Set it up, website script' } } : {}),
  };
}

const guides = [
  { slug: 'zapier', name: 'Zapier', note: 'Through a webhook, to thousands of tools' },
  { slug: 'make', name: 'Make', note: 'Through a webhook, as a step in a scenario' },
  { slug: 'n8n', name: 'n8n', note: 'Through a webhook, also on your own server' },
] as const satisfies { slug: LogoName; name: string; note: string }[];
export type GuideSlug = (typeof guides)[number]['slug'];

export function findGuide(slug: string | undefined) {
  return guides.find((guide) => guide.slug === slug);
}

function describeWebhook(
  { activity, uses, webhook: { addressCount, setUp } }: LoadedIntegrations,
  moments: Moments,
): RowWords {
  if (!setUp) {
    return { note: notSetUp, isLocked: true };
  }
  if (addressCount === 0) {
    return { note: 'Sends each lead or signal to an address of yours' };
  }
  const last = pickActivity(activity, 'webhook')?.lastSentAt ?? null;
  const called =
    last === null
      ? describeUses(pickUses(uses, 'webhook')).replace('Used', 'used')
      : `last called ${lowerFirst(describeAge(last, moments))}`;
  return {
    note: `${formatNumber(addressCount)} ${addressCount === 1 ? 'address' : 'addresses'}, ${called}`,
    state: { status: 'done', words: 'In use' },
  };
}

function writeWebhookRows(loaded: LoadedIntegrations, moments: Moments): IntegrationRow[] {
  const { setUp } = loaded.webhook;
  const described = describeWebhook(loaded, moments);
  return [
    {
      ...described,
      slug: 'webhooks',
      name: 'Webhooks',
      words: 'api json address http anything',
      icon: 'webhook',
      address: `${integrationsAddress}/webhooks`,
      ...(setUp && described.state === undefined
        ? { action: { words: 'See how', label: 'See how webhooks work' } }
        : {}),
    },
    ...guides.map(({ name, note, slug }) => ({
      slug,
      name,
      note: setUp ? note : notSetUp,
      words: 'webhook automation',
      logo: slug,
      isLocked: !setUp,
      address: `${integrationsAddress}/${slug}`,
      ...(setUp ? { action: { words: 'See how', label: `See how to use ${name}` } } : {}),
    })),
  ];
}

export function listIntegrationGroups(
  loaded: LoadedIntegrations,
  moments: Moments,
): IntegrationGroup[] {
  const listAccounts = (names: readonly Platform[]) =>
    names.flatMap((platform) => writeAccountRow(loaded, platform, moments));
  return [
    {
      title: 'Signals come in',
      note: 'What happens there can start something here.',
      rows: [writeScriptRow(loaded, moments), ...listAccounts(['calendly'])],
    },
    {
      title: 'Leads and messages go out',
      note: 'Where a signal or a workflow can send them.',
      rows: listAccounts(['hubspot', 'slack']),
    },
    {
      title: 'Ad platforms',
      note: 'Swiftwing changes audiences there, never ads or budgets.',
      rows: listAccounts(['linkedin', 'meta', 'google_ads']),
    },
    {
      title: 'Anything else',
      note: 'For tools that are not on this page.',
      rows: writeWebhookRows(loaded, moments),
    },
  ];
}

export function searchIntegrations(groups: readonly IntegrationGroup[], search: string) {
  const wanted = search.trim().toLowerCase();
  return groups
    .map((group) => ({
      ...group,
      rows: group.rows.filter(({ name, words }) =>
        `${name} ${words} ${group.title}`.toLowerCase().includes(wanted),
      ),
    }))
    .filter(({ rows }) => rows.length > 0);
}
