import type { BuyingBlock } from '@swift-wing/shared';
import { Button, Meter, Page, PageBar, PhoneRow } from '@swift-wing/ui';
import { Link } from 'react-router';
import { AccountMenu, useAccountName } from '../shell/account-menu.tsx';
import { describeCredits, describePlan, describeRenewal } from '../shell/describe-credits.ts';
import { useWorkspaceSummary } from '../shell/workspace-summary.tsx';
import classes from './more.module.css';

export function meta() {
  return [{ title: 'More | Swiftwing' }];
}

const buyingNotes: Partial<Record<BuyingBlock, string>> = {
  not_set_up:
    'Plans and payments are not set up on this server. Whoever runs it can raise the allowance.',
  not_admin: 'Only an admin of this workspace can change the plan or buy credits.',
};

function CreditPart() {
  const { buyingBlock, canBuyCredits, credits } = useWorkspaceSummary();
  const block = buyingBlock === null ? undefined : buyingNotes[buyingBlock];
  const { label, share } = describeCredits(credits);
  return (
    <section aria-labelledby="credits-title" className={classes['credits']}>
      <h2 id="credits-title" className={classes['number']}>
        {label}
      </h2>
      {share !== null && <Meter share={share} size="thick" />}
      <p className={classes['note']}>{describeRenewal(credits)}</p>
      {canBuyCredits && (
        <Button variant="primary" icon="plus" isWide component={Link} to="/settings/plan/buy">
          Buy credits
        </Button>
      )}
      {block !== undefined && <p className={classes['note']}>{block}</p>}
    </section>
  );
}

export default function More() {
  const { accountProblem, credits, name, plan } = useWorkspaceSummary();
  const accountName = useAccountName();
  return (
    <Page>
      <PageBar title={name} />
      <div className={classes['root']}>
        <CreditPart />
        <PhoneRow
          component={Link}
          to="/settings/plan"
          title="Plan and invoices"
          note={describePlan({ credits, plan })}
        />
        <PhoneRow
          component={Link}
          to="/settings/connected-accounts"
          title="Connected accounts"
          note={accountProblem ?? 'Ad platforms, HubSpot and Slack'}
        />
        <PhoneRow
          component={Link}
          to="/settings/website-script"
          title="Website script"
          note="The code that tells you who visits"
        />
        <PhoneRow
          component={Link}
          to="/settings"
          title="Workspace settings"
          note="Name, limits and emails"
        />
        <AccountMenu position="bottom-end">
          <PhoneRow component="button" title={accountName} note="Your account, and signing out" />
        </AccountMenu>
      </div>
    </Page>
  );
}
