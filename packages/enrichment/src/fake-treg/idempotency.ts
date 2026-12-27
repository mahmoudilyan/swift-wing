import type { ProviderAnswer } from './answers.ts';

export type RecordedCall = { tregCallId: string; answer: ProviderAnswer };
type Entry = { request: string; expiresAt: number; call: RecordedCall | null };
export type Claim =
  | { kind: 'claimed' }
  | { kind: 'running' }
  | { kind: 'other_request' }
  | { kind: 'replay'; call: RecordedCall };

const lifetimeMs = 24 * 60 * 60 * 1000;

function dropExpired(entries: Map<string, { expiresAt: number }>, time: number) {
  for (const [key, { expiresAt }] of entries) {
    if (expiresAt > time) {
      return;
    }
    entries.delete(key);
  }
}

export function createIdempotencyStore(now: () => Date) {
  const entries = new Map<string, Entry>();
  const calls = new Map<string, { call: RecordedCall; expiresAt: number }>();

  return {
    claim(key: string | null, request: string): Claim {
      const time = now().getTime();
      dropExpired(entries, time);
      if (key === null) {
        return { kind: 'claimed' };
      }
      const entry = entries.get(key);
      if (entry === undefined) {
        entries.set(key, { request, expiresAt: time + lifetimeMs, call: null });
        return { kind: 'claimed' };
      }
      if (entry.request !== request) {
        return { kind: 'other_request' };
      }
      return entry.call === null ? { kind: 'running' } : { kind: 'replay', call: entry.call };
    },
    release(key: string | null) {
      if (key !== null && entries.get(key)?.call === null) {
        entries.delete(key);
      }
    },
    save(key: string | null, call: RecordedCall) {
      const time = now().getTime();
      dropExpired(calls, time);
      calls.set(call.tregCallId, { call, expiresAt: time + lifetimeMs });
      const entry = entries.get(key ?? '');
      if (entry !== undefined && isResult(call.answer)) {
        entry.call = call;
      }
    },
    findCall: (tregCallId: string) => calls.get(tregCallId)?.call,
  };
}

function isResult({ isMiss, status }: ProviderAnswer) {
  return isMiss || (status >= 200 && status < 300);
}
