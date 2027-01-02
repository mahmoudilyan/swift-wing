import type { AudienceDetail } from '@swift-wing/shared';
import { describeClosing } from '../company/describe-countries.ts';
import type { Moments } from '../describe-time.ts';
import classes from './audience-page.module.css';
import { LeftOutGroups, RulesLink } from './left-out-groups.tsx';

type LeftOutPartProps = {
  audience: Pick<AudienceDetail, 'closingCountries' | 'isDeleted' | 'leftOut'>;
  moments: Moments;
};

export function LeftOutPart({ audience, moments }: LeftOutPartProps) {
  const { closingCountries, isDeleted, leftOut } = audience;
  const closedLine = describeClosing(closingCountries);
  if (isDeleted || (closedLine === undefined && leftOut.length === 0)) {
    return false;
  }
  return (
    <div className={classes['part']}>
      {closedLine === undefined ? (
        <LeftOutGroups counts={leftOut} moments={moments} />
      ) : (
        <>
          <h2 className={classes['title']}>{closedLine}</h2>
          <RulesLink />
        </>
      )}
    </div>
  );
}
