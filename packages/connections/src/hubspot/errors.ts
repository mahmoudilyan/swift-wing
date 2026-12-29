import { z } from 'zod';
import { readHttpProblem } from '../http.ts';
import type { Problem, ReadProblem } from '../http.ts';

const contextSchema = z.record(z.string(), z.array(z.string())).optional().catch(undefined);

export const hubspotErrorSchema = z.object({
  category: z.string().optional().catch(undefined),
  message: z.string().optional().catch(undefined),
  policyName: z.string().optional().catch(undefined),
  error: z.string().optional().catch(undefined),
  context: contextSchema,
  errors: z
    .array(
      z.object({
        code: z.string().optional().catch(undefined),
        in: z.string().optional().catch(undefined),
        context: contextSchema,
      }),
    )
    .optional()
    .catch(undefined),
});

export type HubspotError = z.output<typeof hubspotErrorSchema>;

const propertyProblemsSchema = z
  .array(z.object({ error: z.string().optional(), name: z.string().optional() }))
  .min(1);

export const searchOperation = 'searchCompanies';

const lockedWaitMs = 2000;
const searchWaitMs = 1000;
const statusesToWaitFor = new Set([423, 477]);

function readPropertyProblem(message: string | undefined) {
  const start = message?.indexOf('[{') ?? -1;
  if (!message || start === -1) return undefined;
  try {
    const list: unknown = JSON.parse(message.slice(start, message.lastIndexOf(']') + 1));
    return propertyProblemsSchema.safeParse(list).data?.[0];
  } catch {
    return undefined;
  }
}

function readContextProperty(error: Pick<HubspotError, 'context'> | undefined) {
  return error?.context?.['propertyName']?.[0] ?? error?.context?.['properties']?.[0];
}

export function readRefusal(error: HubspotError) {
  const [first] = error.errors ?? [];
  const inMessage = readPropertyProblem(error.message);
  const properties = [
    readContextProperty(first),
    inMessage?.name,
    first?.in,
    readContextProperty(error),
  ];
  const codes = [first?.code, inMessage?.error, error.category];
  return {
    property: properties.find((property) => property !== undefined),
    platformCode: codes.find((code) => code !== undefined),
  };
}

function chooseKind(operation: string, error: HubspotError, status: number, problem: Problem) {
  if (statusesToWaitFor.has(status)) return 'rate_limited';
  if (error.error === 'invalid_client') return 'refused';
  if (operation !== 'exchangeCode' && error.error === 'invalid_grant') return 'signed_out';
  if (operation !== 'refresh' && operation !== 'exchangeCode') return problem.kind;
  return problem.kind === 'signed_out' ? 'refused' : problem.kind;
}

function findShortWait(operation: string, status: number) {
  if (status === 423) return lockedWaitMs;
  return status === 429 && operation === searchOperation ? searchWaitMs : undefined;
}

export const readHubspotProblem: ReadProblem = ({ operation, answer, now }) => {
  const problem = readHttpProblem(answer, now);
  if (!problem) return undefined;
  const error = hubspotErrorSchema.safeParse(answer.body).data ?? {};
  return {
    kind: chooseKind(operation, error, answer.status, problem),
    platformCode: error.policyName ?? error.error ?? readRefusal(error).platformCode,
    retryAfterMs: problem.retryAfterMs ?? findShortWait(operation, answer.status),
  };
};
