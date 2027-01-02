import { leftOutWords, nameCountry } from '@swift-wing/shared';
import { Button } from '@swift-wing/ui';
import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { describeMoment } from '../describe-time.ts';
import type { Moments } from '../describe-time.ts';
import { formatNumber } from '../format-count.ts';
import { describeLeftOutTitle, describeMore, joinSameGroups } from './describe-left-out.ts';
import type { PlatformGroups, SharedGroups } from './describe-left-out.ts';
import { FormNote } from './form-part.tsx';
import classes from './left-out-groups.module.css';

const shownAtFirst = 5;

export function RulesLink() {
  return (
    <p className={classes['link']}>
      <a href="/ads/rules" target="_blank" rel="noreferrer">
        Why these rules? (opens in a new tab)
      </a>
    </p>
  );
}

type GroupListProps = { children: ReactNode; shared: SharedGroups; title: string };

function GroupList({ children, shared: { groups }, title }: GroupListProps) {
  const titleId = useId();
  const listId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const hiddenCount = Math.max(0, groups.length - shownAtFirst);
  return (
    <section className={classes['root']} aria-labelledby={titleId}>
      <h2 id={titleId} className={classes['title']}>
        {title}
      </h2>
      {children}
      {groups.length > 0 && (
        <ul id={listId} role="list" aria-labelledby={titleId} className={classes['list']}>
          {(isOpen ? groups : groups.slice(0, shownAtFirst)).map(({ count, country, reason }) => (
            <li key={`${country ?? ''} ${reason}`} className={classes['group']}>
              <span>{nameCountry(country)}</span>{' '}
              <span className={classes['count']}>{formatNumber(count)}</span>{' '}
              <span className={classes['reason']}>{leftOutWords[reason]}</span>
            </li>
          ))}
        </ul>
      )}
      {hiddenCount > 0 && (
        <div>
          <Button
            variant="quiet"
            aria-expanded={isOpen}
            aria-controls={listId}
            onClick={() => {
              setIsOpen(!isOpen);
            }}
          >
            {isOpen ? 'Show fewer' : describeMore(hiddenCount)}
          </Button>
        </div>
      )}
    </section>
  );
}

type LeftOutGroupsProps = { counts: readonly PlatformGroups[]; moments?: Moments };

export function LeftOutGroups({ counts, moments }: LeftOutGroupsProps) {
  return (
    counts.length > 0 && (
      <>
        {joinSameGroups(counts).map((shared) => (
          <GroupList
            key={shared.platforms.join()}
            shared={shared}
            title={describeLeftOutTitle(shared, counts.length)}
          >
            {shared.countedAt !== undefined && moments !== undefined && (
              <FormNote>Last sync: {describeMoment(shared.countedAt, moments)}</FormNote>
            )}
          </GroupList>
        ))}
        <RulesLink />
      </>
    )
  );
}
