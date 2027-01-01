import type { TaskQueue } from '../task-queues.ts';
import type { SignalWithStart } from './create-signaler.ts';

type Work = { workflowId: string; taskQueue: TaskQueue; args: string[] };

function look(signalWithStart: SignalWithStart, workflow: string, work: Work) {
  return signalWithStart(workflow, { ...work, signal: 'look' });
}

export function signalLeadIndex(signalWithStart: SignalWithStart) {
  const work: Work = { workflowId: 'lead-index', taskQueue: 'lists', args: [] };
  return look(signalWithStart, 'leadIndex', work);
}

export function runPeopleSearch(signalWithStart: SignalWithStart, searchId: string) {
  return look(signalWithStart, 'peopleSearch', {
    workflowId: `people-search-${searchId}`,
    taskQueue: 'people-search',
    args: [searchId],
  });
}

export function runListBuild(signalWithStart: SignalWithStart, buildId: string) {
  return look(signalWithStart, 'listBuild', {
    workflowId: `list-build-${buildId}`,
    taskQueue: 'people-search',
    args: [buildId],
  });
}

export function runToolSearch(
  signalWithStart: SignalWithStart,
  { attempt, text }: { text: string; attempt: number },
) {
  return look(signalWithStart, 'toolSearch', {
    workflowId: `tool-search-${text}-${String(attempt)}`,
    taskQueue: 'people-search',
    args: [text, String(attempt)],
  });
}

export function runCompanySearch(
  signalWithStart: SignalWithStart,
  { queryHash, attempt }: { queryHash: string; attempt: number },
) {
  return look(signalWithStart, 'companySearch', {
    workflowId: `company-search-${queryHash.slice(0, 32)}-${String(attempt)}`,
    taskQueue: 'people-search',
    args: [queryHash, String(attempt)],
  });
}
