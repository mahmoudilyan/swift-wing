import { platformLabels } from '@swift-wing/shared';
import type { AudienceDetail } from '@swift-wing/shared';
import { Button, FactList, FactRow, PanelSection } from '@swift-wing/ui';
import { useId } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { describeDailyTime, describeShortDay } from '../describe-time.ts';
import type { Moments } from '../describe-time.ts';
import classes from './audience-facts.module.css';
import { describeWays } from './describe-audience.ts';

type AudienceFactsProps = { audience: AudienceDetail; moments: Moments; phoneAction: ReactNode };

export function AudienceFacts({ audience, moments, phoneAction }: AudienceFactsProps) {
  const id = useId();
  const { createdAt, createdByName, dailyMinute, isDeleted, list, match, targets } = audience;
  return (
    <aside aria-labelledby={id} className={classes['root']}>
      <div className={classes['header']}>
        <h2 id={id} className={classes['title']}>
          Settings
        </h2>
        <p className={classes['note']}>
          {`Made by ${createdByName}, ${describeShortDay(createdAt, moments)}`}
        </p>
      </div>
      <PanelSection title="People">
        <FactList>
          <FactRow name="From list">
            {list === null || list.isDeleted ? (
              `${list?.name ?? 'The list'}, deleted`
            ) : (
              <Link to={`/lists/${list.id}`} className={classes['list']}>
                {list.name}
              </Link>
            )}
          </FactRow>
          <FactRow name="Matched by">{describeWays(match)}</FactRow>
          <FactRow name="Checks the list">{describeDailyTime(dailyMinute, moments)}</FactRow>
        </FactList>
      </PanelSection>
      <PanelSection title="Accounts">
        <FactList>
          {targets.map(({ accountName, id: targetId, platform }) => (
            <FactRow key={targetId} name={platformLabels[platform]}>
              {accountName ?? 'Not connected'}
            </FactRow>
          ))}
        </FactList>
      </PanelSection>
      {!isDeleted && (
        <div className={classes['end']}>
          <Button component={Link} to={`/ads/${audience.id}/settings`}>
            Change settings
          </Button>
          <div className={classes['phoneOnly']}>{phoneAction}</div>
        </div>
      )}
    </aside>
  );
}
