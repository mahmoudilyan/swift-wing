import styles from './hero-scene.module.css';

type EventProps = {
  look: 'saved' | 'failed' | 'retried' | 'current' | 'ahead';
  visible?: 'afterCrash' | 'afterResume';
  time?: string;
  label?: string;
};

function HistoryEvent({ look, visible, time, label }: EventProps) {
  const visibility = visible === undefined ? '' : styles[visible];
  return (
    <span className={`${styles['event']} ${visibility}`} data-look={look}>
      <span className={styles['eventTime']}>{time}</span>
      <span className={styles['eventLabel']}>{label}</span>
    </span>
  );
}

export function HeroHistory() {
  return (
    <div className={`${styles['layer']} ${styles['history']}`}>
      <span className={styles['historyTitle']}>Run history, row 4</span>
      <div className={styles['events']}>
        <span>
          <HistoryEvent look="saved" time="02:14:05" label="First, no match" />
        </span>
        <span>
          <HistoryEvent look="saved" time="02:14:06" label="Second asked" />
        </span>
        <span>
          <HistoryEvent look="failed" time="02:15:36" label="Timed out" />
        </span>
        <span>
          <HistoryEvent look="retried" time="02:15:37" label="Retry 2 of 3" />
        </span>
        <span>
          <HistoryEvent look="ahead" />
          <HistoryEvent look="failed" visible="afterCrash" time="02:15:38" label="Worker crashed" />
        </span>
        <span>
          <HistoryEvent look="ahead" />
          <HistoryEvent
            look="current"
            visible="afterResume"
            time="02:17:41"
            label="Resumed, matched"
          />
        </span>
      </div>
    </div>
  );
}
