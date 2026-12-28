export type ScriptedAnswer =
  | {
      kind: 'refusal';
      status: number;
      code: string;
      retryAfterSeconds?: number;
      details?: Readonly<Record<string, unknown>>;
    }
  | { kind: 'provider'; status: number; body: unknown; costMicros?: number }
  | { kind: 'hang' }
  | { kind: 'drop' }
  | { kind: 'answer_then_drop' };

export type ProviderAnswer = {
  status: number;
  body: unknown;
  costMicros: number | null;
  isMiss: boolean;
};

export function refuse({
  code,
  details,
  retryAfterSeconds,
  status,
}: Omit<Extract<ScriptedAnswer, { kind: 'refusal' }>, 'kind'>): Response {
  const headers = new Headers({ 'X-Treg-Error': '1', 'X-Treg-Error-Code': code });
  if (retryAfterSeconds !== undefined) {
    headers.set('Retry-After', String(retryAfterSeconds));
  }
  const body = { error: code, message: `The sample source refused: ${code}.`, ...details };
  return Response.json(body, { status, headers });
}

export function refuseParameters(): Response {
  return refuse({ status: 400, code: 'catalog_parameter_invalid' });
}

export function answer(
  { body, costMicros, isMiss, status }: ProviderAnswer,
  tregCallId: string,
  isReplay: boolean,
): Response {
  const headers = new Headers({ 'X-Treg-Call-Id': tregCallId, 'X-Treg-Served-Via': 'sample' });
  if (costMicros !== null) {
    headers.set('X-Treg-Cost-Micro', String(isReplay ? 0 : costMicros));
  }
  if (isReplay) {
    headers.set('X-Treg-Idempotent-Replay', 'true');
    headers.set('X-Treg-Original-Cost-Micro', String(costMicros ?? 0));
  }
  if (isMiss) {
    headers.set('X-Treg-Result-State', 'empty');
  }
  return Response.json(body, { status, headers });
}
