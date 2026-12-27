import type { z } from 'zod';
import type { LookupEndpointId } from '../../provider-catalog.ts';
import type { EnrichmentInputs } from '../../usable-inputs.ts';
import type { Verification } from '../outcomes.ts';

export type AdapterAnswer =
  | { kind: 'found'; value: string; verification: Verification | null }
  | { kind: 'not_found' }
  | { kind: 'rejected' }
  | { kind: 'unreadable' };

export type LookupAdapter = {
  endpointId: LookupEndpointId;
  method: 'GET' | 'POST';
  toRequest: (inputs: EnrichmentInputs) => Record<string, string | boolean> | null;
  readAnswer: (body: unknown, inputs: EnrichmentInputs) => AdapterAnswer;
  missStatuses: readonly number[];
  throttleStatuses: readonly number[];
};

export function readWith<Schema extends z.ZodType>(
  schema: Schema,
  body: unknown,
  read: (answer: z.output<Schema>) => AdapterAnswer,
): AdapterAnswer {
  const result = schema.safeParse(body);
  return result.success ? read(result.data) : { kind: 'unreadable' };
}
