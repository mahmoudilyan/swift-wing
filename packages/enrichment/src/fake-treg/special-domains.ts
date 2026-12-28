import type { ScriptedAnswer } from './answers.ts';

export type SpecialBehaviour = { kind: 'miss' } | { kind: 'slow'; ms: number } | ScriptedAnswer;

const busyAnswers = 2;
const busy = {
  kind: 'refusal',
  status: 429,
  code: 'provider_rate_limited',
  retryAfterSeconds: 2,
} as const;

const behaviours: ReadonlyMap<string, SpecialBehaviour> = new Map<string, SpecialBehaviour>([
  ['miss.example', { kind: 'miss' }],
  ['slow.example', { kind: 'slow', ms: 5000 }],
  ['timeout.example', { kind: 'hang' }],
  ['broken.example', { kind: 'provider', status: 502, body: {}, costMicros: 0 }],
  ['optedout.example', { kind: 'refusal', status: 451, code: 'opted_out' }],
  ['nomoney.example', { kind: 'refusal', status: 402, code: 'insufficient_balance' }],
]);

export function createSpecialDomains() {
  const busyCounts = new Map<string, number>();

  return function findSpecialBehaviour(domain: string | undefined, request: string) {
    if (domain !== 'busy.example') {
      return behaviours.get(domain ?? '');
    }
    const count = busyCounts.get(request) ?? 0;
    busyCounts.set(request, count + 1);
    return count < busyAnswers ? busy : undefined;
  };
}
