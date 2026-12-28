import { z } from 'zod';
import { interpretAnswer, interpretBody } from './interpret-answer.ts';
import { noTrace } from './outcomes.ts';
import type { CallReader, Charge, TregOutcome, TregSettings } from './outcomes.ts';
import { sendRequest } from './send-request.ts';
import type { NoAnswer, TregAnswer } from './send-request.ts';

type RecoverRequest<Value> = {
  tregCallId: string | null;
  reader: CallReader<Value>;
  priceMicros: number;
  timeoutMs: number;
};
type Reading<Value> = { kind: 'read'; value: Value } | { kind: 'missing' } | TregOutcome<never>;

const resultSchema = z.object({ stored: z.boolean(), response: z.unknown() });
const callSchema = z.object({ charged_micro: z.number().int().min(0) });

function readRecord<Schema extends z.ZodType>(
  answer: TregAnswer | NoAnswer,
  schema: Schema,
  now: Date,
): Reading<z.output<Schema>> {
  if (answer.kind === 'answer' && answer.status >= 200 && answer.status < 300) {
    const result = schema.safeParse(answer.body.kind === 'json' ? answer.body.value : undefined);
    return result.success ? { kind: 'read', value: result.data } : { kind: 'missing' };
  }
  if (answer.kind === 'answer' && [404, 410].includes(answer.status)) {
    return { kind: 'missing' };
  }
  const outcome = interpretAnswer<never>(
    answer,
    { isFree: true, missStatuses: [], throttleStatuses: [], read: () => ({ kind: 'unreadable' }) },
    0,
    now,
  );
  return outcome.kind === 'answer_lost' ? { kind: 'missing' } : outcome;
}

async function readBoth(settings: TregSettings, tregCallId: string, timeoutMs: number) {
  const path = `/calls/${encodeURIComponent(tregCallId)}`;
  const request = { method: 'GET', parameters: {}, timeoutMs, workspaceId: null } as const;
  const [stored, call] = await Promise.all([
    sendRequest(settings, { ...request, path: `${path}/result` }),
    sendRequest(settings, { ...request, path }),
  ]);
  return {
    stored: readRecord(stored, resultSchema, settings.now()),
    call: readRecord(call, callSchema, settings.now()),
  };
}

function readStored<Value>(response: unknown, reader: CallReader<Value>, charge: Charge) {
  const body = { kind: 'json', value: response } as const;
  const answer = { kind: 'answer', status: 200, headers: new Headers(), body } as const;
  return interpretBody(answer, reader, charge);
}

function readCharged(call: Reading<z.output<typeof callSchema>>): Charge | null {
  return call.kind === 'read' ? { micros: call.value.charged_micro, source: 'treg' } : null;
}

function explainMissingAnswer(
  stored: Reading<unknown>,
  call: Reading<unknown>,
  charge: Charge | null,
): TregOutcome<never> | null {
  if (stored.kind === 'failed_retryable' || stored.kind === 'account_problem') {
    return stored;
  }
  if (charge !== null) {
    const reason = stored.kind === 'failed_final' ? stored.reason : 'answer_unreadable';
    return { kind: 'failed_final', reason, charge, trace: noTrace };
  }
  return call.kind === 'failed_retryable' || call.kind === 'account_problem' ? call : null;
}

export async function recoverAnswer<Value>(
  settings: TregSettings,
  { tregCallId, reader, priceMicros, timeoutMs }: RecoverRequest<Value>,
): Promise<TregOutcome<Value>> {
  const trace = { ...noTrace, tregCallId };
  const lost = { kind: 'unknown_charge', reason: 'answer_lost', mayRepeat: false, trace } as const;
  if (tregCallId === null) {
    return lost;
  }
  const { stored, call } = await readBoth(settings, tregCallId, timeoutMs);
  const charge = readCharged(call);
  if (stored.kind === 'read' && stored.value.stored) {
    const assumed = { micros: priceMicros, source: 'assumed' } as const;
    return { ...readStored(stored.value.response, reader, charge ?? assumed), trace };
  }
  const outcome = explainMissingAnswer(stored, call, charge);
  return outcome === null ? lost : { ...outcome, trace };
}
