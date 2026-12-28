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
