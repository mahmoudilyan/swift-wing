import { adCountryRules } from '@swift-wing/shared';
import type { AdCountryRule } from '@swift-wing/shared';
import { useId } from 'react';
import { describeRule } from './describe-rules.ts';
import classes from './rule-list.module.css';

function Rule({ rule }: { rule: AdCountryRule }) {
  const titleId = useId();
  const { certainty, checkedOn, name, sources, who, why } = describeRule(rule);
  return (
    <section aria-labelledby={titleId} className={classes['rule']}>
      <h2 id={titleId} className={classes['name']}>
        {name}
      </h2>
      <dl className={classes['facts']}>
        <dt>Who can be sent</dt>
        <dd className={classes['who']}>{who}</dd>
        <dt>Why</dt>
        <dd>{why}</dd>
        <dt>How sure we are</dt>
        <dd>{certainty}</dd>
        <dt>Last checked</dt>
        <dd>{checkedOn}</dd>
        <dt>{sources.length === 1 ? 'Source' : 'Sources'}</dt>
        {sources.length === 0 ? (
          <dd>We have not read the law</dd>
        ) : (
          sources.map(({ label, url }) => (
            <dd key={url}>
              <a href={url} target="_blank" rel="noreferrer">
                {label}
              </a>
            </dd>
          ))
        )}
      </dl>
    </section>
  );
}

export function RuleList() {
  return (
    <div className={classes['root']}>
      <div className={classes['intro']}>
        <p className={classes['notAdvice']}>This is not legal advice.</p>
        <p>
          Swiftwing looks at the country of each lead and at every country your company works in.
          The strictest rule counts. A country that is not named here follows the rule for every
          other country.
        </p>
        <p>
          A phone number or a website from another country can make the rule stricter, never looser.
          The same is true for a country that Swiftwing found.
        </p>
        <p>Contact details that Swiftwing found are not sent in any country.</p>
        <p>Links to a source open in a new tab.</p>
      </div>
      {adCountryRules.map((rule) => (
        <Rule key={rule.name} rule={rule} />
      ))}
    </div>
  );
}
