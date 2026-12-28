import type { LookupOutput, WorkflowStart, WorkflowStep } from '@swift-wing/shared';
import type { IconName, LogoName } from '@swift-wing/ui';

export type StepLook = { icon: IconName; logo?: LogoName };

const startIcons: Record<WorkflowStart['type'], IconName> = {
  lead_joins_list: 'lists',
  value_found: 'mail',
  lookup_finds_nothing: 'dash',
  schedule: 'history',
  by_hand: 'play',
  signal_happens: 'signals',
};

const lookupIcons: Record<LookupOutput, IconName> = {
  work_email: 'mail',
  phone_number: 'phone',
  company_domain: 'company',
  job_title: 'account',
};

const stepLooks: Record<Exclude<WorkflowStep['type'], 'find'>, StepLook> = {
  if_else: { icon: 'branch' },
  wait: { icon: 'history' },
  add_to_audience: { icon: 'ads' },
  send_to_hubspot: { icon: 'connect', logo: 'hubspot' },
  post_to_slack: { icon: 'connect', logo: 'slack' },
  call_webhook: { icon: 'webhook' },
  change_list: { icon: 'add-to-list' },
};

export function findStartLook(type: WorkflowStart['type']): StepLook {
  return { icon: startIcons[type] };
}

export function findLookupLook(output: LookupOutput): StepLook {
  return { icon: lookupIcons[output] };
}

export function findStepLook(step: WorkflowStep): StepLook {
  return step.type === 'find' ? findLookupLook(step.output) : stepLooks[step.type];
}
