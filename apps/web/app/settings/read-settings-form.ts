import {
  largestLeadLimit,
  largestRunLimit,
  nameSchema,
  workspaceSettingsSchema,
} from '@swift-wing/shared';
import type { EmailChoices, SettingsChange } from '@swift-wing/shared';
import { formatNumber } from '../format-count.ts';

export type SettingsErrors = { name?: string; runLimit?: string; leadLimit?: string };

const microsPerCredit = 1000;

const { leadLimitMicros, runLimitMicros } = workspaceSettingsSchema.shape;

function readText(form: FormData, name: string) {
  const value = form.get(name);
  return typeof value === 'string' ? value.trim() : '';
}

function readMicros(form: FormData, name: string) {
  const text = readText(form, name);
  return text === '' ? null : Number(text) * microsPerCredit;
}

function readWorkspace(form: FormData) {
  const name = nameSchema.safeParse(readText(form, 'name'));
  const runLimit = runLimitMicros.safeParse(readMicros(form, 'runLimit'));
  const leadLimit = leadLimitMicros.safeParse(readMicros(form, 'leadLimit'));
  if (name.success && runLimit.success && leadLimit.success) {
    return {
      workspace: {
        name: name.data,
        runLimitMicros: runLimit.data,
        leadLimitMicros: leadLimit.data,
      },
    };
  }
  const errors: SettingsErrors = {
    ...(name.success
      ? {}
      : {
          name: readText(form, 'name') === '' ? 'Enter a name.' : 'Use 200 characters or fewer.',
        }),
    ...(runLimit.success
      ? {}
      : { runLimit: `Enter a whole number from 1 to ${formatNumber(largestRunLimit)}.` }),
    ...(leadLimit.success
      ? {}
      : {
          leadLimit: `Enter a whole number from 1 to ${formatNumber(largestLeadLimit)}, or leave it empty.`,
        }),
  };
  return { errors };
}

function readEmails(form: FormData): EmailChoices {
  return {
    runFinished: form.has('runFinished'),
    runPaused: form.has('runPaused'),
    failure: form.has('failure'),
    lowCredits: form.has('lowCredits'),
    firstVisit: form.has('firstVisit'),
  };
}

type SettingsForm =
  { change: SettingsChange; errors?: never } | { change?: never; errors: SettingsErrors };

export function readSettingsForm(form: FormData): SettingsForm {
  const emails = form.has('hasEmails') ? { emails: readEmails(form) } : {};
  if (!form.has('hasWorkspace')) {
    return { change: emails };
  }
  const { errors, workspace } = readWorkspace(form);
  return workspace === undefined ? { errors } : { change: { workspace, ...emails } };
}
