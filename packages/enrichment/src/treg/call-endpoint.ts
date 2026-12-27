import { interpretAnswer } from './interpret-answer.ts';
import { noTrace } from './outcomes.ts';
import type { CallReader, TregLogEvent, TregOutcome, TregSettings } from './outcomes.ts';
import type { RateGate } from './rate-gate.ts';
import { isTregRefusal, readCode } from './read-headers.ts';
import { recoverAnswer } from './recover-answer.ts';
import { sendRequest } from './send-request.ts';
import type { NoAnswer, TregAnswer } from './send-request.ts';

export type EndpointCall<Value> = {
  endpointId: string;
  method: 'GET' | 'POST';
  parameters: Readonly<Record<string, unknown>>;
  workspaceId: string;
  idempotencyKey?: string | undefined;
  maximumMicros: number;
  timeoutMs: number;
  isBackground: boolean;
  reader: CallReader<Value>;
};

const recoveryTimeoutMs = 20_000;
const ourFaults: ReadonlySet<string> = new Set(['source_error', 'source_unavailable']);

function chooseLevel({ kind, ...outcome }: TregOutcome<unknown>): TregLogEvent['level'] {
  if (kind === 'found' || kind === 'not_found') {
    return 'info';
  }
  const isOurFault = 'reason' in outcome && ourFaults.has(outcome.reason);
  return kind === 'account_problem' || isOurFault ? 'error' : 'warn';
}

function readLogCode(answer: TregAnswer | NoAnswer) {
  if (answer.kind !== 'answer') {
    return answer.kind;
  }
  return isTregRefusal(answer) ? readCode(answer) : null;
}

function keepUnknown<Value>(outcome: TregOutcome<Value>): TregOutcome<Value> {
  const { kind, trace } = outcome;
  return kind === 'failed_retryable' || kind === 'account_problem'
    ? { kind: 'unknown_charge', reason: 'answer_lost', mayRepeat: false, trace }
    : outcome;
}

function logOutcome<Value>(
  settings: TregSettings,
  { endpointId, maximumMicros, workspaceId }: EndpointCall<Value>,
  answer: TregAnswer | NoAnswer,
  outcome: TregOutcome<Value>,
  startedAt: Date,
) {
  const details = {
    endpointId,
    workspaceId,
    status: answer.kind === 'answer' ? answer.status : null,
    code: readLogCode(answer),
    tregCallId: outcome.trace.tregCallId,
    durationMs: settings.now().getTime() - startedAt.getTime(),
  };
  const reason = 'reason' in outcome ? outcome.reason : outcome.kind;
  settings.log({ level: chooseLevel(outcome), event: `treg_${reason}`, ...details });
  if ('charge' in outcome && outcome.charge.micros > maximumMicros) {
    settings.log({ level: 'error', event: 'treg_charged_over_maximum', ...details });
  }
}

export async function callEndpoint<Value>(
  settings: TregSettings,
  gate: RateGate,
  call: EndpointCall<Value>,
): Promise<TregOutcome<Value>> {
  const retryAfterMs = await gate.takeTurn(call.endpointId, call.isBackground);
  if (retryAfterMs > 0) {
    return {
      kind: 'failed_retryable',
      reason: 'rate_limited',
      retryAfterMs,
      countsAsSend: false,
      trace: noTrace,
    };
  }
  const { endpointId, maximumMicros, reader, timeoutMs, ...request } = call;
  const startedAt = settings.now();
  const answer = await sendRequest(settings, {
    path: `/call/${endpointId}`,
    method: request.method,
    parameters: request.parameters,
    workspaceId: request.workspaceId,
    idempotencyKey: request.idempotencyKey,
    maximumMicros,
    timeoutMs,
  });
  const interpreted = interpretAnswer(answer, reader, maximumMicros, settings.now());
  let outcome: TregOutcome<Value>;
  if (interpreted.kind === 'answer_lost') {
    const recovered = await recoverAnswer(settings, {
      tregCallId: interpreted.tregCallId,
      reader,
      priceMicros: maximumMicros,
      timeoutMs: Math.min(timeoutMs, recoveryTimeoutMs),
    });
    outcome = reader.isFree ? recovered : keepUnknown(recovered);
  } else {
    outcome = interpreted;
  }
  logOutcome(settings, call, answer, outcome, startedAt);
  return outcome;
}
