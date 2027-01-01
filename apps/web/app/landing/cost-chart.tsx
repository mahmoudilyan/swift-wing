import styles from './guarantees.module.css';

const label =
  'Chart: three leads used 1.9 of 2 credits, so the run paused before the next lookup of 0.2 credits.';

const rows = [
  { name: 'Lead 1', credits: 0.5 },
  { name: 'Lead 2', credits: 0.9 },
  { name: 'Lead 3', credits: 0.5 },
  { name: 'Lead 4, paused', credits: 0.2 },
] as const;

export function CostChart() {
  return (
    <div role="img" aria-label={label} className={`${styles['panel']} ${styles['cost']}`}>
      <div className={styles['plot']}>
        <span className={styles['limitLine']} />
        <span className={styles['limitLabel']}>Run limit 2 credits</span>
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
