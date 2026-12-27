import { Icon } from '@swift-wing/ui';
import type { ReactNode } from 'react';
import styles from './hero-scene.module.css';
import { sampleLeads, sourceCredits, sourceNames } from './sample-leads.ts';

function SourceCard({ index, children }: { index: 0 | 1 | 2; children: ReactNode }) {
  return (
    <div className={styles['card']}>
      <span className={styles['cardName']}>{sourceNames[index]}</span>
      <span className={styles['cardCredits']}>{sourceCredits[index]} credits</span>
      <span className={styles['cardAnswer']}>{children}</span>
    </div>
  );
}

export function HeroCards() {
  return (
    <div className={`${styles['layer']} ${styles['cards']}`}>
      <span className={styles['elbow']} />
      <span className={styles['elbow']} />
      <span className={styles['connector']} />
      <span className={styles['connector']} />
      <SourceCard index={0}>
        <span>
          <Icon name="cross" />
          No match
        </span>
      </SourceCard>
      <SourceCard index={1}>
        <span className={styles['beforeCrash']}>
          <Icon name="retry" />
          Retrying, 2 of 3
        </span>
        <span className={styles['whileCrashed']}>
          <Icon name="retry" />
          Waiting for a worker
        </span>
        <span className={styles['afterResume']}>
          <Icon name="check" />
          {sampleLeads[3]?.email}
        </span>
      </SourceCard>
      <SourceCard index={2}>
        <span className={styles['beforeResume']}>Not asked yet</span>
        <span className={styles['afterResume']}>Not asked</span>
      </SourceCard>
    </div>
  );
}
