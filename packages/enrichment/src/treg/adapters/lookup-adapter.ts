import type { z } from 'zod';
import type { LookupEndpointId } from '../../provider-catalog.ts';
import type { EnrichmentInputs } from '../../usable-inputs.ts';
import type { CompanyFacts, Verification } from '../outcomes.ts';
import type { TregParameters } from '../send-request.ts';

export type AdapterAnswer =
  | { kind: 'found'; value: string; verification: Verification | null }
  | { kind: 'facts'; facts: CompanyFacts }
  | { kind: 'not_found' }
  | { kind: 'rejected' }
  | { kind: 'unreadable' };

type ParameterValues = Record<string, string | number | boolean>;
type BodyValue =
  string | number | boolean | readonly BodyValue[] | { readonly [name: string]: BodyValue };
type BodyValues = Record<string, BodyValue>;
export type LookupParameters = BodyValues | [ParameterValues];

type RequestBuilder =
  | { method: 'GET'; toRequest: (inputs: EnrichmentInputs) => ParameterValues | null }
  | { method: 'POST'; toRequest: (inputs: EnrichmentInputs) => LookupParameters | null };

export type LookupAdapter = RequestBuilder & {
  endpointId: LookupEndpointId;
  readAnswer: (body: unknown, inputs: EnrichmentInputs) => AdapterAnswer;
  missStatuses: readonly number[];
  throttleStatuses: readonly number[];
};

export function describeRequest(
  adapter: RequestBuilder,
  inputs: EnrichmentInputs,
): TregParameters | null {
  if (adapter.method === 'GET') {
    const parameters = adapter.toRequest(inputs);
    return parameters === null ? null : { method: 'GET', parameters };
  }
  const parameters = adapter.toRequest(inputs);
  return parameters === null ? null : { method: 'POST', parameters };
}

export function readWith<Schema extends z.ZodType>(
  schema: Schema,
  body: unknown,
  read: (answer: z.output<Schema>) => AdapterAnswer,
): AdapterAnswer {
  const result = schema.safeParse(body);
  return result.success ? read(result.data) : { kind: 'unreadable' };
}
