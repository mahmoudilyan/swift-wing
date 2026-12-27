import type { SyncFailure, SyncStart } from '@swift-wing/database';

export type Reference = { targetId: string; syncId: string };
export type Retried = { earlierWaits: number };

export type PlatformProblem =
  | { status: 'wait'; waitMs: number }
  | { status: 'missing' }
  | { status: 'failed'; failure: SyncFailure };

export type Stopped = { status: 'stopped' };
export type BatchResult =
  PlatformProblem | Stopped | { status: 'sent' } | { status: 'done' } | { status: 'replan' };

export type AudienceActivities = {
  beginAudienceSync: (targetId: string) => Promise<SyncStart>;
  ensureAudience: (
    request: Reference & Retried,
  ) => Promise<PlatformProblem | Stopped | { status: 'ready'; settleMs: number }>;
  forgetAudience: (reference: Reference) => Promise<void>;
  planAudienceSync: (
    request: Reference & { planId: string },
  ) => Promise<Stopped | { status: 'planned'; optOutMark: string }>;
  sendAudienceBatch: (
    request: Reference & Retried & { optOutMark: string },
  ) => Promise<BatchResult>;
  finishAudienceSync: (request: Reference & { isSent: boolean }) => Promise<void>;
  failAudienceSync: (request: Reference & { failure: SyncFailure }) => Promise<void>;
  planOptOutRemovals: (request: {
    targetId: string;
    planId: string;
  }) => Promise<{ listReadAt: string }>;
  sendOptOutBatch: (
    request: Retried & { targetId: string; planId: string },
  ) => Promise<BatchResult>;
  finishOptOuts: (request: { targetId: string; listReadAt: string }) => Promise<void>;
  readAudienceAnswer: (request: Retried & { targetId: string }) => Promise<AnswerResult>;
  removeAudience: (request: Retried & { targetId: string }) => Promise<BatchResult>;
  failAudienceRemoval: (request: { targetId: string }) => Promise<void>;
  revokeConnection: (connectionId: string) => Promise<void>;
  forgetConnection: (connectionId: string) => Promise<void>;
};

export type AnswerResult =
  | { status: 'ended' }
  | { status: 'wait'; waitMs: number }
  | { status: 'waiting'; waitingSince: string; firstWaitMs: number };
