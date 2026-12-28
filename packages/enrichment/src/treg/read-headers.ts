import { z } from 'zod';
import type { CallTrace, Charge } from './outcomes.ts';
import { isTregCode } from './refusal-codes.ts';
import type { AnswerBody, TregAnswer } from './send-request.ts';

const maximumTraceLength = 200;
const refusalBodySchema = z.object({
  error: z.string().nullish().catch(null),
  call_id: z
    .string()
    .regex(/^(?!\.+$)[\w.:-]{1,200}$/)
    .nullish()
    .catch(null),
  retry_after_s: z.number().min(0).nullish().catch(null),
  resets_at: z.string().nullish().catch(null),
});

function readShortHeader(headers: Headers, name: string) {
  return headers.get(name)?.slice(0, maximumTraceLength) ?? null;
}

export function readTrace({ headers }: TregAnswer): CallTrace {
  return {
    tregCallId: readShortHeader(headers, 'X-Treg-Call-Id'),
    servedVia: readShortHeader(headers, 'X-Treg-Served-Via'),
  };
}

export function readCharge({ headers }: TregAnswer): Charge | null {
  const isReplay = headers.get('X-Treg-Idempotent-Replay') === 'true';
  const value = headers.get(isReplay ? 'X-Treg-Original-Cost-Micro' : 'X-Treg-Cost-Micro');
  const micros = Number(value ?? '');
  return value !== null && /^\d+$/.test(value.trim()) && Number.isSafeInteger(micros)
    ? { micros, source: 'treg' }
    : null;
}

export function readRefusalBody(body: AnswerBody) {
  const result = refusalBodySchema.safeParse(body.kind === 'json' ? body.value : {});
  return result.success ? result.data : {};
}

export function readCode({ headers, body }: TregAnswer) {
  const code = headers.get('X-Treg-Error-Code') ?? readRefusalBody(body).error ?? '';
  return /^[a-z][a-z0-9_]{0,99}$/.test(code) ? code : null;
}

export function isTregRefusal(answer: TregAnswer) {
  const { headers, status } = answer;
  if (status === 401) {
    return !headers.has('X-Treg-Upstream-Failed');
  }
  if (headers.get('X-Treg-Error') === '1') {
    return true;
  }
  const code = readCode(answer);
  return (
    [409, 410, 451].includes(status) &&
    code !== null &&
    (headers.has('X-Treg-Error-Code') || isTregCode(code))
  );
}
