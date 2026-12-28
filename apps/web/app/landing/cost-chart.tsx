import styles from './guarantees.module.css';

const label =
  'Chart: three leads used 19 of 20 credits, so the run paused before the next lookup of 2 credits.';

const rows = [
  { name: 'Lead 1', credits: 5 },
  { name: 'Lead 2', credits: 9 },
  { name: 'Lead 3', credits: 5 },
  { name: 'Lead 4, paused', credits: 2 },
] as const;

export function CostChart() {
  return (
    <div role="img" aria-label={label} className={`${styles['panel']} ${styles['cost']}`}>
      <div className={styles['plot']}>
        <span className={styles['limitLine']} />
        <span className={styles['limitLabel']}>Run limit 20 credits</span>
        {rows.map(({ name, credits }) => (
          <div key={name} className={styles['costRow']}>
            <span className={styles['costName']}>{name}</span>
            <span className={styles['costCredits']}>{credits} credits</span>
            <span className={styles['costBar']} />
          </div>
        ))}
      </div>
    </div>
  );
}
