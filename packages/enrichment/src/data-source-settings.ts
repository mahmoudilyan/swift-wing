import { dataSourceModes } from '@swift-wing/shared';
import type { DataSourceStatus } from '@swift-wing/shared';
import { z } from 'zod';

export type DataSourceMode = DataSourceStatus['mode'];
export type DataKind = 'live' | 'sample';

export type DataSourceSettings =
  | { mode: 'live'; token: string; url: string; organizationId: string | null }
  | { mode: 'sample' }
  | { mode: 'off' };

export type DataSourceDecision =
  { mode: DataSourceMode } | { setting: 'TREG_MODE' | 'TREG_TOKEN'; refusal: string };

export const dataKindRefusals = {
  holds_sample: 'This database holds sample data. Use a new database for live lookups.',
  holds_live: 'This database holds live data. Use a new database for sample lookups.',
} as const;

const sampleRefusals = {
  token: 'Remove TREG_TOKEN or TREG_MODE=sample. They cannot be used together.',
  production: 'TREG_MODE=sample is not allowed in production.',
} as const;

const emptyToUndefined = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

function isSafeAddress(value: string) {
  if (!URL.canParse(value)) {
    return false;
  }
  const { protocol, hostname } = new URL(value);
  return (
    protocol === 'https:' || (protocol === 'http:' && ['localhost', '127.0.0.1'].includes(hostname))
  );
}

function hasNoCredentials(value: string) {
  if (!URL.canParse(value)) {
    return true;
  }
  const { password, username } = new URL(value);
  return username === '' && password === '';
}

export function decideDataSourceMode({
  mode,
  hasToken,
  isProduction,
}: {
  mode: DataSourceMode | undefined;
  hasToken: boolean;
  isProduction: boolean;
}): DataSourceDecision {
  if (mode === undefined) {
    return { mode: hasToken ? 'live' : 'off' };
  }
  if (mode === 'live' && !hasToken) {
    return { setting: 'TREG_TOKEN', refusal: 'TREG_TOKEN is required when TREG_MODE is live.' };
  }
  if (mode === 'sample' && (hasToken || isProduction)) {
    return {
      setting: 'TREG_MODE',
      refusal: hasToken ? sampleRefusals.token : sampleRefusals.production,
    };
  }
  return { mode };
}

export function decideDataKind({
  mode,
  dataKind,
  hasPaidRecords,
}: {
  mode: DataSourceMode;
  dataKind: DataKind | null;
  hasPaidRecords: boolean;
}): { result: 'claimed'; dataKind: DataKind | null } | { result: keyof typeof dataKindRefusals } {
  const held = dataKind ?? (hasPaidRecords ? 'live' : null);
  if (mode === 'off' || held === null || held === mode) {
    return { result: 'claimed', dataKind: mode === 'off' ? held : mode };
  }
  return { result: held === 'sample' ? 'holds_sample' : 'holds_live' };
}

export const dataSourceEnvironmentSchema = z
  .object({
    NODE_ENV: z.string().optional(),
    TREG_MODE: z.preprocess(emptyToUndefined, z.enum(dataSourceModes).optional()),
    TREG_TOKEN: z.preprocess(
      emptyToUndefined,
      z
        .string()
        .trim()
        .regex(/^[\x21-\x7e]+$/, 'TREG_TOKEN contains characters that are not allowed.')
        .optional(),
    ),
    TREG_URL: z.preprocess(
      emptyToUndefined,
      z
        .string()
        .trim()
        .refine(isSafeAddress, 'TREG_URL must start with https://.')
        .refine(hasNoCredentials, 'TREG_URL must not contain a user name or password.')
        .default('https://treg.to'),
    ),
    TREG_ORG_ID: z.preprocess(emptyToUndefined, z.string().trim().optional()),
  })
  .transform((environment, context): DataSourceSettings => {
    const { NODE_ENV, TREG_MODE, TREG_ORG_ID, TREG_TOKEN, TREG_URL } = environment;
    const decision = decideDataSourceMode({
      mode: TREG_MODE,
      hasToken: TREG_TOKEN !== undefined,
      isProduction: NODE_ENV === 'production',
    });
    if ('refusal' in decision) {
      context.addIssue({ code: 'custom', message: decision.refusal, path: [decision.setting] });
      return z.NEVER;
    }
    if (decision.mode === 'live' && TREG_TOKEN !== undefined) {
      return {
        mode: 'live',
        token: TREG_TOKEN,
        url: TREG_URL,
        organizationId: TREG_ORG_ID ?? null,
      };
    }
    return { mode: decision.mode === 'sample' ? 'sample' : 'off' };
  });
