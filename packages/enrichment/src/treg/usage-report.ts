import { z } from 'zod';
import { isLookupEndpointId, readListPriceMicros } from '../provider-catalog.ts';
import { toolCompanyCostMicros } from '../tool-query.ts';
import { toolCompaniesId } from './tool-companies.ts';

export type SpendReport = {
  microsByWorkspace: ReadonlyMap<string, number>;
  untaggedMicros: number;
};
export type PriceReading =
  | {
      kind: 'price';
      priceMicros: number;
      isBlocked: boolean;
      isSuperseded: boolean;
      isSynchronous: boolean;
    }
  | { kind: 'unreadable' };
export type SpendDifference = {
  workspaceId: string;
  reportedMicros: number;
  recordedMicros: number;
};
export type PriceProblem = 'price_changed' | 'blocked' | 'superseded' | 'not_synchronous';

export const signalChecksTag = 'signals';
const allowedDifferenceMicros = 1000;

const usageSchema = z.object({
  rows: z.array(
    z.object({
      day: z.string(),
      tag: z.string().nullish(),
      cost_micro: z.number().int().min(0),
    }),
  ),
});
const cost = z.object({ usd: z.number().min(0) });
const endpointSchema = z.object({
  cost: cost.optional().catch(undefined),
  blocked: z.boolean().nullish().catch(null),
  superseded_by: z.string().nullish().catch(null),
  async: z.boolean().nullish().catch(null),
});
const catalogSchema = z.object({
  endpoint: endpointSchema.optional().catch(undefined),
  ...endpointSchema.shape,
});

export function readSpendReport(body: unknown, day: string): SpendReport | null {
  const result = usageSchema.safeParse(body);
  if (!result.success) {
    return null;
  }
  const microsByWorkspace = new Map<string, number>();
  let untaggedMicros = 0;
  for (const row of result.data.rows.filter((candidate) => candidate.day.startsWith(day))) {
    const workspaceId = row.tag?.replace(/^workspace=/, '') ?? '';
    if (workspaceId === '') {
      untaggedMicros += row.cost_micro;
    } else {
      microsByWorkspace.set(
        workspaceId,
        (microsByWorkspace.get(workspaceId) ?? 0) + row.cost_micro,
      );
    }
  }
  return { microsByWorkspace, untaggedMicros };
}

export function readCatalogPrice(body: unknown): PriceReading {
  const result = catalogSchema.safeParse(body);
  if (!result.success) {
    return { kind: 'unreadable' };
  }
  const endpoint = result.data.endpoint ?? result.data;
  const usd = (endpoint.cost ?? result.data.cost)?.usd;
  if (usd === undefined) {
    return { kind: 'unreadable' };
  }
  return {
    kind: 'price',
    priceMicros: Math.round(usd * 1_000_000),
    isBlocked: endpoint.blocked === true,
    isSuperseded: typeof endpoint.superseded_by === 'string' && endpoint.superseded_by !== '',
    isSynchronous: endpoint.async !== true,
  };
}

export function findSpendDifferences(
  { microsByWorkspace }: SpendReport,
  recordedByWorkspace: ReadonlyMap<string, number>,
): SpendDifference[] {
  return [...new Set([...microsByWorkspace.keys(), ...recordedByWorkspace.keys()])]
    .map((workspaceId) => ({
      workspaceId,
      reportedMicros: microsByWorkspace.get(workspaceId) ?? 0,
      recordedMicros: recordedByWorkspace.get(workspaceId) ?? 0,
    }))
    .filter(
      ({ reportedMicros, recordedMicros }) =>
        Math.abs(reportedMicros - recordedMicros) > allowedDifferenceMicros,
    );
}

const searchPrices = new Map<string, number>([[toolCompaniesId, toolCompanyCostMicros]]);

export function findPriceProblems(
  endpointId: string,
  reading: Extract<PriceReading, { kind: 'price' }>,
): PriceProblem[] {
  const expected = isLookupEndpointId(endpointId)
    ? readListPriceMicros(endpointId)
    : (searchPrices.get(endpointId) ?? 0);
  const problems: PriceProblem[] = [];
  if (reading.priceMicros !== expected) {
    problems.push('price_changed');
  }
  if (reading.isBlocked) {
    problems.push('blocked');
  }
  if (reading.isSuperseded) {
    problems.push('superseded');
  }
  if (!reading.isSynchronous) {
    problems.push('not_synchronous');
  }
  return problems;
}
