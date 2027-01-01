import type { CompanyFacts } from '@swift-wing/shared';

export type { CompanyFacts };
export type Verification = 'verified' | 'unverified' | 'no_status';
export type FoundValue = {
  value: string;
  verification: Verification | null;
  facts?: CompanyFacts;
};
export type Charge = { micros: number; source: 'treg' | 'assumed' };
export type CallTrace = { tregCallId: string | null; servedVia: string | null };

export type RetryReason =
  | 'busy'
  | 'rate_limited'
  | 'still_running'
  | 'provider_throttled'
  | 'provider_failed'
  | 'unreachable';
export type FinalReason =
  | 'rejected'
  | 'opted_out'
  | 'provider_failed'
  | 'answer_unreadable'
  | 'source_unavailable'
  | 'source_error'
  | 'missing_input';
export type UnknownReason = 'timed_out' | 'connection_lost' | 'cost_missing' | 'answer_lost';
export type AccountReason = 'balance_empty' | 'daily_cap' | 'token_rejected' | 'workspace_cap';

export type TregOutcome<Value> =
  | { kind: 'found'; value: Value; charge: Charge; trace: CallTrace }
  | { kind: 'not_found'; charge: Charge; trace: CallTrace; facts?: CompanyFacts }
  | {
      kind: 'failed_retryable';
      reason: RetryReason;
      retryAfterMs: number;
      countsAsSend: boolean;
      trace: CallTrace;
    }
  | { kind: 'failed_final'; reason: FinalReason; charge: Charge; trace: CallTrace }
  | { kind: 'unknown_charge'; reason: UnknownReason; mayRepeat: boolean; trace: CallTrace }
  | {
      kind: 'account_problem';
      scope: 'server' | 'workspace';
      reason: AccountReason;
      retryAt: Date | null;
      trace: CallTrace;
    };

export type AnswerReading<Value> =
  | { kind: 'found'; value: Value }
  | { kind: 'not_found'; facts?: CompanyFacts }
  | { kind: 'rejected' }
  | { kind: 'unreadable' };

export type CallReader<Value> = {
  isFree: boolean;
  missStatuses: readonly number[];
  throttleStatuses: readonly number[];
  read: (body: unknown) => AnswerReading<Value>;
};

export type TregLogEvent = {
  level: 'info' | 'warn' | 'error';
  event: string;
  endpointId: string;
  workspaceId: string | null;
  status: number | null;
  code: string | null;
  tregCallId: string | null;
  durationMs: number;
};

export type TregSettings = {
  url: string;
  token: string;
  organizationId?: string | null;
  fetch: (request: Request) => Promise<Response>;
  now: () => Date;
  log: (event: TregLogEvent) => void;
};

export const noTrace: CallTrace = { tregCallId: null, servedVia: null };
export const noCharge: Charge = { micros: 0, source: 'treg' };
