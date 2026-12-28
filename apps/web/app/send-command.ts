import { errorSchema } from '@swift-wing/shared';
import type { WorkflowProblem } from '@swift-wing/shared';
import { z } from 'zod';
import { renewSession } from './renew-session.ts';

export type Refusal = {
  value?: never;
  error: string;
  code?: string | undefined;
  count?: number | undefined;
  problems?: WorkflowProblem[] | undefined;
};
export type Answer<Value> = { value: Value; error?: never } | Refusal;

export const unreachable = 'We could not reach our server. Try again.';

const valueSchema = z.object({ value: z.unknown().optional() });

type CommandRequest<Value> = {
  address: string;
  body: object;
  schema: z.ZodType<Value>;
  signal?: AbortSignal;
};

export async function sendCommand<Value>({
  address,
  body,
  schema,
  signal,
}: CommandRequest<Value>): Promise<Answer<Value>> {
  try {
    await renewSession();
    const response = await fetch(address, {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'content-type': 'application/json' },
      ...(signal === undefined ? {} : { signal }),
    });
    const answer: unknown = await response.json();
    const problem = errorSchema.safeParse(answer);
    return problem.success
      ? problem.data
      : { value: schema.parse(valueSchema.parse(answer).value) };
  } catch {
    return { error: unreachable };
  }
}

export async function readJson<Schema extends z.ZodType>(
  address: string,
  schema: Schema,
  signal: AbortSignal,
): Promise<z.output<Schema> | undefined> {
  try {
    const response = await fetch(address, { signal });
    return response.ok ? schema.safeParse(await response.json()).data : undefined;
  } catch {
    return undefined;
  }
}
