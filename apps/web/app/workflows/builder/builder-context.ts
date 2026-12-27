import { createContext, useContext } from 'react';
import type { BuilderState } from './use-builder.ts';
import type { useStepEdits } from './use-step-edits.ts';
import type { WorkflowActions } from './use-workflow-actions.ts';

export type Builder = BuilderState & {
  edits: ReturnType<typeof useStepEdits>;
  actions: WorkflowActions;
};

const BuilderContext = createContext<Builder | null>(null);

export const BuilderProvider = BuilderContext;

export function useBuilderPage() {
  const builder = useContext(BuilderContext);
  if (builder === null) {
    throw new Error('The builder is known only on its page');
  }
  return builder;
}
