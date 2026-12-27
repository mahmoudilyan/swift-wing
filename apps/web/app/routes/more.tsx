import { Button, Meter, Page, PageBar, PhoneRow } from '@swift-wing/ui';
import { Link } from 'react-router';
import { AccountMenu, useAccountName } from '../shell/account-menu.tsx';
import { describeCredits, describePlan, describeRenewal } from '../shell/describe-credits.ts';
import { useWorkspaceSummary } from '../shell/workspace-summary.tsx';
import classes from './more.module.css';

export function meta() {
  return [{ title: 'More | Swiftwing' }];
}

function CreditPart() {
  const { canBuyCredits, credits } = useWorkspaceSummary();
  const { label, share } = describeCredits(credits);
  return (
    <section aria-labelledby="credits-title" className={classes['credits']}>
      <h2 id="credits-title" className={classes['number']}>
        {label}
      </h2>
      {share !== null && <Meter share={share} size="thick" />}
      <p className={classes['note']}>{describeRenewal(credits)}</p>
      {canBuyCredits ? (
        <Button variant="primary" icon="plus" isWide component={Link} to="/settings/plan/buy">
          Buy credits
        </Button>
      ) : (
        <>
          <Button variant="primary" icon="plus" isWide disabled aria-describedby="buying-note">
            Buy credits
          </Button>
          <p id="buying-note" className={classes['note']}>
            Buying credits is not set up on this server.
          </p>
        </>
      )}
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
