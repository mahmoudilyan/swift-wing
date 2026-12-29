import { findRowInputs, isRunWaitingForAnswer, saveResolvedDomain } from '@swift-wing/database';
import { sourceUnavailable } from '@swift-wing/enrichment';
import { foldText } from '@swift-wing/shared';
import type { FoundValue, TregOutcome } from '@swift-wing/enrichment/treg';
import { ApplicationFailure } from '@temporalio/activity';
import type { LookupContext } from './lookup-context.ts';
import { keepAlive } from './keep-alive.ts';
import type { PreparedRow, RowInput } from './run-steps.ts';

const rememberedCompanies = 5000;

type Resolved = { kind: 'resolved'; domain: string | null };
type Unavailable = { kind: 'unavailable' };

function readDomainAnswer(outcome: TregOutcome<FoundValue>): Resolved | Unavailable | PreparedRow {
  switch (outcome.kind) {
    case 'found':
      return { kind: 'resolved', domain: outcome.value.value };
    case 'not_found':
      return { kind: 'resolved', domain: null };
    case 'failed_final':
      return { kind: outcome.reason === sourceUnavailable ? 'unavailable' : 'ready' };
    case 'failed_retryable':
      return { kind: 'wait', milliseconds: outcome.retryAfterMs };
    case 'unknown_charge':
      throw ApplicationFailure.retryable('A company got no answer', 'NoAnswer');
    case 'account_problem':
      return outcome.scope === 'server'
        ? { kind: 'blocked', reason: 'service_unavailable' }
        : { kind: 'ready' };
  }
}

export function createDomainFinder({ database, source }: LookupContext) {
  const known = new Map<string, string | null>();

  function remember(company: string, domain: string | null) {
    const [oldest] = known.keys();
    if (oldest !== undefined && known.size >= rememberedCompanies) {
      known.delete(oldest);
    }
    known.set(company, domain);
  }

  async function findDomain(workspaceId: string, company: string) {
    const key = foldText(company);
    const remembered = known.get(key);
    if (remembered !== undefined) {
      return { kind: 'resolved', domain: remembered } as const;
    }
    const answer = readDomainAnswer(
      await keepAlive(source.treg.findCompanyDomain({ workspaceId, company })),
    );
    if (answer.kind === 'resolved') {
      remember(key, answer.domain);
    }
    return answer;
  }

  return async ({ rowId, runId, workspaceId }: RowInput): Promise<PreparedRow> => {
    const row = { workspaceId, runId, rowId };
    const company = (await findRowInputs(database, row))?.['company'];
    if (company === undefined) {
      return { kind: 'ready' };
    }
    const answer = await findDomain(workspaceId, company);
    if (answer.kind === 'unavailable') {
      return (await isRunWaitingForAnswer(database, { workspaceId, runId }))
        ? { kind: 'blocked', reason: 'service_unavailable' }
        : { kind: 'ready' };
    }
    if (answer.kind !== 'resolved') {
      return answer;
    }
    if (answer.domain !== null) {
      await saveResolvedDomain(database, { ...row, domain: answer.domain });
    }
    return { kind: 'ready' };
  };
}
