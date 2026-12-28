import type { SignalOptions, Site } from '@swift-wing/shared';
import { useState } from 'react';
import type { SubmitEvent } from 'react';
import type { Answer } from '../send-command.ts';
import { sendSignalCommand } from './signal-commands.ts';
import { checkDraft, readPreviewRequest } from './signal-draft.ts';
import type { SignalDraft, SignalErrors } from './signal-draft.ts';
import type { TrackedSignalInput } from '@swift-wing/shared';
import { usePreview } from './use-preview.ts';

export type FormSites = { isAdmin: boolean; sites: readonly Pick<Site, 'id' | 'readsForms'>[] };

export type SignalFormOptions = {
  options: SignalOptions;
  formSites: FormSites;
  start: SignalDraft;
  send: (input: TrackedSignalInput) => Promise<Answer<unknown>>;
  onSent: () => void;
};

const fields = 'input:not([type="hidden"]), select, textarea, button, [data-field-error]';

function focusFirstProblem() {
  requestAnimationFrame(() => {
    const problem = document.querySelector<HTMLElement>('main [data-problem]');
    const field =
      problem?.querySelector<HTMLElement>('[aria-invalid="true"]') ??
      problem?.querySelector<HTMLElement>(fields);
    field?.focus();
  });
}

export function useSignalForm({ formSites, onSent, options, send, start }: SignalFormOptions) {
  const [draft, setDraft] = useState(start);
  const [readsForms, setReadsForms] = useState(false);
  const [isPressed, setIsPressed] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const counting = usePreview(readPreviewRequest(draft));

  const { errors: found, input } = checkDraft(draft);
  const site = formSites.sites.find(({ id }) => id === draft.siteId);
  const needsForms = draft.kind === 'form_sent' && site !== undefined && !site.readsForms;
  const formsError = needsForms && !readsForms;
  const errors: SignalErrors = isPressed ? found : {};

  async function turnOnForms() {
    if (site === undefined || !needsForms) {
      return undefined;
    }
    const { error } = await sendSignalCommand({ intent: 'read-forms', siteId: site.id });
    return error;
  }

  async function deliver(wanted: TrackedSignalInput) {
    setIsSending(true);
    setProblem(null);
    const refusal = (await turnOnForms()) ?? (await send(wanted)).error;
    setIsSending(false);
    if (refusal === undefined) {
      onSent();
    } else {
      setProblem(refusal);
    }
  }

  return {
    counting,
    draft,
    errors,
    formSites,
    hasFormsError: isPressed && formsError,
    isChanged: JSON.stringify(draft) !== JSON.stringify(start),
    isSending,
    needsForms,
    options,
    problem,
    readsForms,
    change: (part: Partial<SignalDraft>) => {
      setDraft((current) => ({ ...current, ...part }));
    },
    setReadsForms,
    submit: (event: SubmitEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (isSending) {
        return;
      }
      if (input === undefined || formsError) {
        setIsPressed(true);
        focusFirstProblem();
        return;
      }
      void deliver(input);
    },
  };
}

export type SignalForm = ReturnType<typeof useSignalForm>;
