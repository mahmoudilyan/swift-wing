import type { PreparedInput } from '@swift-wing/enrichment';

export type RunInput = { workspaceId: string; runId: string };
export type RowInput = RunInput & { rowId: string; pass: number };
export type UnpreparedRow = RowInput & { needed: PreparedInput };
export type StepInput = RowInput & { position: number };

export type BlockReason = 'service_unavailable' | 'workspace_allowance';

export type StepResult =
  | { kind: 'next' | 'ended' | 'broken' | 'run_not_running' }
  | { kind: 'wait'; milliseconds: number }
  | { kind: 'no_room'; neededMicros: number }
  | { kind: 'blocked'; reason: BlockReason };

export type PreparedRow =
  | Extract<StepResult, { kind: 'blocked' }>
  | { kind: 'wait'; milliseconds: number; wasRefused: boolean }
  | { kind: 'ready' | 'unreadable' };
