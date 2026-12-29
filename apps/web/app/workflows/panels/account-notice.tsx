import { asksHubspot, findHubspotObstacle, platformLabels } from '@swift-wing/shared';
import type { AccountState, HubspotObstacle, Platform, WorkflowStep } from '@swift-wing/shared';
import { Button, Notice } from '@swift-wing/ui';
import { useBuilderPage } from '../builder/builder-context.ts';
import type { Builder } from '../builder/builder-context.ts';
import { isStepSetUp } from '../builder/step-choices.ts';

export function AccountLink({ children }: { children: string }) {
  return (
    <Button component="a" href="/settings/integrations" target="_blank" rel="noreferrer">
      {children}
    </Button>
  );
}

type Account = { name: string; state: AccountState | HubspotObstacle };

const worst: readonly AccountState[] = ['not_set_up', 'signed_out', 'not_connected'];

function pickWorst(accounts: readonly Account[]) {
  return worst
    .map((state) => accounts.find((account) => account.state === state))
    .find((account) => account !== undefined);
}

function nameLookups(step: WorkflowStep, options: Builder['options']): Account[] {
  return step.type === 'find' && !isStepSetUp(step.output, options)
    ? [{ name: 'This lookup', state: 'not_set_up' }]
    : [];
}

function findAskedAccount(step: WorkflowStep, { accounts }: Builder['options']) {
  const state = asksHubspot(step) ? findHubspotObstacle(accounts.hubspot) : null;
  return state === null ? undefined : { name: platformLabels.hubspot, state };
}

function findAccount(step: WorkflowStep, options: Builder['options']): Account | undefined {
  const { accounts, ads, audiences, webhooks } = options;
  const ofPlatform = (platform: Platform, state: AccountState) => ({
    name: platformLabels[platform],
    state,
  });
  switch (step.type) {
    case 'send_to_hubspot':
      return pickWorst([ofPlatform('hubspot', accounts.hubspot.state)]);
    case 'post_to_slack':
      return pickWorst([ofPlatform('slack', accounts.slack.state)]);
    case 'if_else':
      return findAskedAccount(step, options);
    case 'call_webhook':
      return webhooks.setUp ? undefined : { name: 'Calling webhooks', state: 'not_set_up' };
    case 'add_to_audience':
      return ads.state === 'not_set_up'
        ? { name: 'Ad platforms', state: 'not_set_up' }
        : pickWorst(
            audiences
              .filter(({ id }) => id === step.audienceId)
              .flatMap(({ platforms }) => platforms)
              .map(({ platform, state }) => ofPlatform(platform, state)),
          );
    default:
      return pickWorst(nameLookups(step, options));
  }
}

function describeAccount({ name, state }: Account) {
  const verb = name === 'Ad platforms' ? "aren't" : "isn't";
  switch (state) {
    case 'signed_out':
      return {
        title: `${name} signed you out`,
        text: 'Leads stop at this step.',
        button: `Sign in to ${name} again`,
      };
    case 'needs_sign_in':
      return {
        title: `An admin has to sign in to ${name} once more`,
        text: 'Swiftwing may not read your companies there yet.',
        button: `Sign in to ${name} again`,
      };
    case 'not_connected':
      return { title: `${name} ${verb} connected.`, button: `Connect ${name}` };
    default:
      return { title: `${name} ${verb} set up on this server.` };
  }
}

export function AccountNotice({ step }: { step: WorkflowStep }) {
  const { options } = useBuilderPage();
  const account = findAccount(step, options);
  if (account === undefined) {
    return null;
  }
  const { button, text, title } = describeAccount(account);
  return (
    <Notice
      title={title}
      tone={account.state === 'signed_out' ? 'failed' : 'plain'}
      action={button !== undefined && <AccountLink>{button}</AccountLink>}
    >
      {text}
    </Notice>
  );
}
