import type { Site } from '@swift-wing/shared';
import { Button, CheckList, CheckRow, SettingPart } from '@swift-wing/ui';
import { Form, Link } from 'react-router';
import { describeAge } from '../describe-time.ts';
import type { Moments } from '../describe-time.ts';
import { listCheckViews } from './describe-check.ts';
import type { CheckView } from './describe-check.ts';
import classes from './websites.module.css';
import { writeSettingsAddress } from './websites-page.ts';

type CheckPartProps = {
  site: Site | null;
  origin: string;
  moments: Moments;
  isChecking: boolean;
  emailsFirstVisit?: boolean;
};

function describeButton(site: Site | null, isChecking: boolean) {
  if (isChecking) {
    return 'Checking';
  }
  return (site?.check ?? null) === null ? 'Check the site' : 'Check again';
}

function describeFirstVisit(
  { firstVisitAt }: Site,
  { emailsFirstVisit = false }: Pick<CheckPartProps, 'emailsFirstVisit'>,
) {
  if (firstVisitAt !== null) {
    return '';
  }
  return emailsFirstVisit
    ? 'An email tells you when the first visit comes in.'
    : 'The first visit shows up here by itself.';
}

function describeLast({ isChecking, moments, site, ...choice }: Omit<CheckPartProps, 'origin'>) {
  if (site === null) {
    return 'Name your website first.';
  }
  if (isChecking) {
    return `You can leave this page. ${describeFirstVisit(site, choice)}`.trim();
  }
  if (site.check === null) {
    return describeFirstVisit(site, choice);
  }
  const age = describeAge(site.check.checkedAt, moments);
  return `Last checked ${age.charAt(0).toLowerCase()}${age.slice(1)}.`;
}

type VisitActionProps = { site: Site | null; view: CheckView };

function VisitAction({ site, view: { state, step } }: VisitActionProps) {
  return (
    step === 'visit' &&
    state === 'waiting' &&
    site !== null && (
      <Button component="a" href={`https://${site.domain}`} target="_blank" rel="noreferrer">
        Open the site
      </Button>
    )
  );
}

export function CheckPart({ origin, ...facts }: CheckPartProps) {
  const { isChecking, moments, site } = facts;
  return (
    <SettingPart
      title="3. Check it"
      note="Swiftwing opens your site as a visitor would. It takes about 10 seconds."
      width={720}
    >
      <CheckList label="What the check looks at" isBusy={isChecking}>
        {listCheckViews(site, { isChecking, moments, origin }).map((view) => (
          <CheckRow
            key={view.step}
            state={view.state}
            name={view.name}
            note={view.note}
            help={view.help}
            action={<VisitAction site={site} view={view} />}
          />
        ))}
      </CheckList>
      <Form method="post" preventScrollReset className={classes['checkLine']}>
        <Button type="submit" variant="primary" isBusy={isChecking} disabled={site === null}>
          {describeButton(site, isChecking)}
        </Button>
        <span role="status" className={classes['quiet']}>
          {describeLast(facts)}
        </span>
      </Form>
      {site !== null && (
        <div>
          <Button component={Link} to={writeSettingsAddress(site.id)}>
            All settings
          </Button>
        </div>
      )}
    </SettingPart>
  );
}
