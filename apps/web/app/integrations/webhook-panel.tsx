import { Button, PanelSection, SidePanel } from '@swift-wing/ui';
import { Link } from 'react-router';
import type { Moments } from '../describe-time.ts';
import { pickActivity, pickUses } from './describe-integrations.ts';
import type { GuideSlug, LoadedIntegrations } from './describe-integrations.ts';
import { LastDays, UsedBy } from './integration-parts.tsx';
import classes from './integrations.module.css';

const example = JSON.stringify(
  {
    id: '0193b4c0-0000-7000-8000-000000000001',
    workflow: { id: '0193b4c0-0000-7000-8000-000000000002', name: 'Pricing page' },
    list: { id: '0193b4c0-0000-7000-8000-000000000003', name: 'Visitors' },
    lead: {
      id: '0193b4c0-0000-7000-8000-000000000004',
      fields: { company: 'Alder & Rowe', company_domain: 'alder-rowe.example' },
      columns: { Company: 'Alder & Rowe' },
      email_verified: false,
    },
  },
  null,
  2,
);

const lastSteps = [
  'In Swiftwing, make a signal or a workflow, choose Call a webhook and paste the address.',
];

const guideSteps: Record<GuideSlug, readonly string[]> = {
  zapier: [
    'In Zapier, make a Zap that starts with Webhooks by Zapier, and choose Catch Hook.',
    'Copy the webhook address it shows.',
    ...lastSteps,
    'Once a lead has arrived, press Test trigger in Zapier and add the steps that follow.',
  ],
  make: [
    'In Make, start a scenario with the module Webhooks, Custom webhook.',
    'Add a webhook and copy its address.',
    ...lastSteps,
    'Run the scenario once in Make, so that it learns the fields from the first lead.',
  ],
  n8n: [
    'In n8n, start a workflow with the Webhook node and set its HTTP method to POST.',
    'Copy the production address and turn the n8n workflow on.',
    ...lastSteps,
  ],
};

function MakeOne() {
  return (
    <div className={classes['actions']}>
      <Button component={Link} to="/signals/new">
        New signal
      </Button>
      <Button variant="quiet" component={Link} to="/workflows/new">
        New workflow
      </Button>
    </div>
  );
}

function NotSetUp() {
  return (
    <PanelSection>
      <p className={classes['soft']}>
        Webhooks are not set up on this server. Whoever runs it can add a signing key.
      </p>
    </PanelSection>
  );
}

function WhatArrives() {
  return (
    <PanelSection title="What arrives">
      <p className={classes['soft']}>
        A POST request with JSON for each lead. The columns are those of your list.
      </p>
      <pre tabIndex={0} aria-label="Example of the JSON" className={classes['code']}>
        {example}
      </pre>
      <p className={classes['soft']}>
        Every request is signed. The webhook step of a workflow shows the signing secret.
      </p>
    </PanelSection>
  );
}

type WebhookPanelProps = {
  loaded: LoadedIntegrations;
  moments: Moments;
  onClose: () => void;
};

export function WebhookPanel({ loaded, moments, onClose }: WebhookPanelProps) {
  const { setUp } = loaded.webhook;
  return (
    <SidePanel
      title="Webhooks"
      note="Sends each lead or signal to an address of yours"
      onClose={onClose}
    >
      {setUp ? (
        <>
          <UsedBy uses={pickUses(loaded.uses, 'webhook')} />
          <LastDays
            activity={pickActivity(loaded.activity, 'webhook')}
            moments={moments}
            sentName="Delivered"
          />
          <WhatArrives />
          <PanelSection>
            <MakeOne />
          </PanelSection>
        </>
      ) : (
        <NotSetUp />
      )}
    </SidePanel>
  );
}

type GuidePanelProps = {
  guide: { slug: GuideSlug; name: string };
  isSetUp: boolean;
  onClose: () => void;
};

export function GuidePanel({ guide: { name, slug }, isSetUp, onClose }: GuidePanelProps) {
  return (
    <SidePanel title={name} note="Through a webhook" onClose={onClose}>
      {isSetUp ? (
        <>
          <PanelSection title="How to set it up">
            <ol className={classes['steps']}>
              {guideSteps[slug].map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            <MakeOne />
          </PanelSection>
          <WhatArrives />
        </>
      ) : (
        <NotSetUp />
      )}
    </SidePanel>
  );
}
