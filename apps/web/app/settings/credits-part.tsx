import type { Billing } from '@swift-wing/shared';
import { Button, SettingPart } from '@swift-wing/ui';
import { Link } from 'react-router';
import { formatNumber } from '../format-count.ts';
import { formatMonth } from '../format-day.ts';
import classes from './credits-part.module.css';
import {
  describeBought,
  describeCreditsNote,
  describeUsed,
  measureCredits,
} from './describe-credits-part.ts';

type CreditsPartProps = { billing: Billing };

function CreditBar({ credits }: Pick<Billing, 'credits'>) {
  const { lookups, search } = measureCredits(credits);
  return (
    <div aria-hidden="true" className={classes['bar']} data-credit-bar>
      <span className={classes['lookups']} style={{ width: `${lookups * 100}%` }} />
      <span className={classes['search']} style={{ width: `${search * 100}%` }} />
    </div>
  );
}

function CreditKey({ credits: { lookups, search } }: Pick<Billing, 'credits'>) {
  return (
    <ul role="list" className={classes['key']}>
      <li>
        <span
          aria-hidden="true"
          className={`${classes['square'] ?? ''} ${classes['lookups'] ?? ''}`}
        />
        Lookups, {formatNumber(lookups)}
      </li>
      <li>
        <span
          aria-hidden="true"
          className={`${classes['square'] ?? ''} ${classes['search'] ?? ''}`}
        />
        New people from search, {formatNumber(search)}
      </li>
    </ul>
  );
}

export function CreditsPart({ billing }: CreditsPartProps) {
  const { canBuyCredits, credits, month, setup } = billing;
  const { note, title } = describeUsed(credits);
  const bought = describeBought(credits);
  return (
    <SettingPart
      title={`Credits in ${formatMonth(month)}`}
      note={describeCreditsNote(billing)}
      width={880}
    >
      <div className={classes['root']}>
        <div className={classes['numbers']}>
          <p className={classes['left']}>{title}</p>
          {note !== null && <p className={classes['soft']}>{note}</p>}
        </div>
        <CreditBar credits={credits} />
        <CreditKey credits={credits} />
        {bought !== null && <p>{bought}</p>}
        {setup === 'not_set_up' && credits.total !== null && (
          <p className={classes['soft']}>
            Plans and payments are not set up on this server. Whoever runs it can raise the
            allowance.
          </p>
        )}
        {canBuyCredits && (
          <div className={classes['phoneOnly']}>
            <Button variant="primary" icon="plus" isWide component={Link} to="/settings/plan/buy">
              Buy credits
            </Button>
          </div>
        )}
      </div>
    </SettingPart>
  );
}
