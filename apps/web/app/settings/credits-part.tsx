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
  listCreditParts,
} from './describe-credits-part.ts';

type CreditsPartProps = { billing: Billing };

type PartsProps = { parts: ReturnType<typeof listCreditParts> };

function CreditBar({ parts }: PartsProps) {
  return (
    <div aria-hidden="true" className={classes['bar']} data-credit-bar>
      {parts.map(({ part, share }) => (
        <span key={part} className={classes[part]} style={{ width: `${share * 100}%` }} />
      ))}
    </div>
  );
}

function CreditKey({ parts }: PartsProps) {
  return (
    <ul role="list" className={classes['key']}>
      {parts.map(({ credits, label, part }) => (
        <li key={part}>
          <span
            aria-hidden="true"
            className={`${classes['square'] ?? ''} ${classes[part] ?? ''}`}
          />
          {label}, {formatNumber(credits)}
        </li>
      ))}
    </ul>
  );
}

export function CreditsPart({ billing }: CreditsPartProps) {
  const { canBuyCredits, credits, month, setup } = billing;
  const { note, title } = describeUsed(credits);
  const bought = describeBought(credits);
  const parts = listCreditParts(credits);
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
        <CreditBar parts={parts} />
        <CreditKey parts={parts} />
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
