import styles from './guarantees.module.css';

const label = 'Chart: a run of 12,000 rows crashed on row 7,413 and resumed on the same row.';

export function CrashChart() {
  return (
    <div role="img" aria-label={label} className={`${styles['panel']} ${styles['crash']}`}>
      <div className={styles['plot']}>
        <span className={styles['listSize']}>12,000 rows</span>
        <span className={styles['firstRun']} />
        <span className={styles['handoff']} />
        <span className={styles['crashMark']} />
        <span className={styles['secondRun']} />
        <span className={styles['crashNote']}>
          <span className={styles['time']}>02:15:38</span>
          <span className={styles['crashed']}>Crashed on row&nbsp;7,413</span>
        </span>
        <span className={styles['resumeNote']}>
          <span className={styles['time']}>02:17:41</span>
          <span className={styles['resumed']}>Resumed on row&nbsp;7,413</span>
        </span>
      </div>
    </div>
  );
}
