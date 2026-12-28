import type { WorkflowOptions, WorkflowStarterSlug } from '@swift-wing/shared';
import { workflowStarterNames, workflowStarterSlugs } from '@swift-wing/shared';
import { Button, EmptyState, Icon, Logo } from '@swift-wing/ui';
import { Link } from 'react-router';
import type { StepLook } from '../step-looks.ts';
import classes from './no-workflows.module.css';

export type StarterSetUp = Record<WorkflowStarterSlug, boolean>;

type Starter = StepLook & { note: string; notSetUp?: string };

const starters: Record<WorkflowStarterSlug, Starter> = {
  'enrich-every-new-lead': {
    icon: 'mail',
    note: 'Looks up the email, then the phone if there is none',
  },
  'hand-verified-leads-to-sales': {
    icon: 'connect',
    logo: 'hubspot',
    note: 'Sends each one to HubSpot once its email is verified',
    notSetUp: "HubSpot isn't set up on this server",
  },
  'keep-an-ad-audience-up-to-date': {
    icon: 'ads',
    note: 'Adds and removes people as a list changes',
    notSetUp: "Ad platforms aren't set up on this server",
  },
  'reach-companies-that-view-your-pricing': {
    icon: 'signals',
    note: 'Finds a work email, then tells you in Slack',
    notSetUp: "Slack isn't set up on this server",
  },
  'win-stores-that-start-using-a-tool': {
    icon: 'signals',
    note: 'Sends the ones with an email to HubSpot, and the others to Slack',
    notSetUp: "HubSpot and Slack aren't both set up on this server",
  },
};

export function readStarterSetUp({
  accounts,
  ads,
}: Pick<WorkflowOptions, 'accounts' | 'ads'>): StarterSetUp {
  const hasHubspot = accounts.hubspot.state !== 'not_set_up';
  const hasSlack = accounts.slack.state !== 'not_set_up';
  return {
    'enrich-every-new-lead': true,
    'hand-verified-leads-to-sales': hasHubspot,
    'keep-an-ad-audience-up-to-date': ads.state !== 'not_set_up',
    'reach-companies-that-view-your-pricing': hasSlack,
    'win-stores-that-start-using-a-tool': hasHubspot && hasSlack,
  };
}

function StarterLink({ isSetUp, slug }: { isSetUp: boolean; slug: WorkflowStarterSlug }) {
  const { icon, logo, note, notSetUp = note } = starters[slug];
  return (
    <Link to={`/workflows/new?from=${slug}`} className={classes['starter']}>
      {logo === undefined ? <Icon name={icon} /> : <Logo name={logo} />}
      <span className={classes['words']}>
        <span className={classes['name']}>{workflowStarterNames[slug]}</span>
        <span className={classes['note']}>{isSetUp ? note : notSetUp}</span>
      </span>
      <Icon name="chevron-right" />
    </Link>
  );
}

export function NoWorkflows({ setUp }: { setUp: StarterSetUp }) {
  return (
    <div className={classes['root']}>
      <EmptyState
        title="No workflows yet"
        actions={
          <span className={classes['editable']}>
            <Button variant="primary" icon="plus" component={Link} to="/workflows/new">
              New workflow
            </Button>
          </span>
        }
      >
        A workflow does the next steps for you. It looks a lead up, checks the answer, and sends the
        lead where it should go.
        <span className={classes['biggerScreen']}>Workflows are built on a bigger screen.</span>
      </EmptyState>
      <section aria-labelledby="starters" className={classes['starters']}>
        <h3 id="starters" className={classes['title']}>
          Or start from one of these
        </h3>
        <ul role="list" className={classes['list']}>
          {workflowStarterSlugs.map((slug) => (
            <li key={slug}>
              <StarterLink slug={slug} isSetUp={setUp[slug]} />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
