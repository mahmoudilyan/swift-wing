import type { SyncFailure, SyncStart } from '@swift-wing/database';

export type Reference = { targetId: string; syncId: string };
export type RemovalReference = { targetId: string; planId: string };
export type Retried = { earlierWaits: number };

export type PlatformProblem =
  | { status: 'wait'; waitMs: number }
  | { status: 'missing' }
  | { status: 'failed'; failure: SyncFailure };

type Stopped = { status: 'stopped' };
export type BatchResult =
  PlatformProblem | Stopped | { status: 'sent' } | { status: 'done' } | { status: 'replan' };

export type Plan = { mark: string; madeAt: string };

export type AudienceActivities = {
  beginAudienceSync: (targetId: string) => Promise<SyncStart>;
  ensureAudience: (
    request: Reference & Retried,
  ) => Promise<PlatformProblem | Stopped | { status: 'ready'; settleMs: number }>;
  forgetAudience: (reference: Reference) => Promise<void>;
  planAudienceSync: (request: Reference) => Promise<Stopped | { status: 'planned'; plan: Plan }>;
  sendAudienceBatch: (request: Reference & Retried & { plan: Plan }) => Promise<BatchResult>;
  finishAudienceSync: (request: Reference & { isSent: boolean }) => Promise<void>;
  failAudienceSync: (request: Reference & { failure: SyncFailure }) => Promise<void>;
  planRemovals: (request: {
    targetId: string;
  }) => Promise<Stopped | { status: 'planned'; planId: string }>;
  sendRemovalBatch: (request: RemovalReference & Retried) => Promise<BatchResult>;
  finishRemovals: (reference: RemovalReference) => Promise<void>;
  failRemovals: (request: RemovalReference & { failure: SyncFailure }) => Promise<void>;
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
