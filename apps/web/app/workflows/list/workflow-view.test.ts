import { expect, test } from 'vitest';
import { readWorkflowView, writeWorkflowView } from './workflow-view.ts';

const read = (query: string) => readWorkflowView(new URLSearchParams(query));

test('keeps what the page can show of an address', () => {
  expect(read('search=%20leads%20&state=failed,on,none&page=3')).toEqual({
    search: 'leads',
    states: ['on', 'failed'],
    page: 3,
  });
  expect(read('page=-1')).toEqual({ search: '', states: [], page: 1 });
});

test('writes an address without what is usual', () => {
  expect(writeWorkflowView({ search: '', states: [], page: 1 }).toString()).toBe('');
  const view = { search: 'a & b', states: ['on', 'off'], page: 2 } as const;
  expect(readWorkflowView(writeWorkflowView(view))).toEqual(view);
});
