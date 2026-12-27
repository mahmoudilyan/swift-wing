import { workflowFilterSchema } from '@swift-wing/shared';
import type { WorkflowFilter } from '@swift-wing/shared';

export type WorkflowView = { search: string; states: readonly WorkflowFilter[]; page: number };

const longestSearch = 200;
const lastPage = 100_000;

export function readWorkflowView(searchParams: URLSearchParams): WorkflowView {
  const page = Number(searchParams.get('page') ?? '1');
  const asked = (searchParams.get('state') ?? '').split(',');
  return {
    search: (searchParams.get('search') ?? '').trim().slice(0, longestSearch),
    states: workflowFilterSchema.options.filter((state) => asked.includes(state)),
    page: Number.isSafeInteger(page) && page > 0 && page <= lastPage ? page : 1,
  };
}

export function writeWorkflowView({ page, search, states }: WorkflowView) {
  return new URLSearchParams([
    ...(search === '' ? [] : [['search', search]]),
    ...(states.length === 0 ? [] : [['state', states.join(',')]]),
    ...(page === 1 ? [] : [['page', String(page)]]),
  ]);
}
