import styles from './closing.module.css';
import { LandingActions } from './landing-actions.tsx';
import text from './landing.module.css';

export function Closing() {
  return (
    <section aria-labelledby="closing-title" className={styles['closing']}>
      <div className={styles['message']}>
        <h2 id="closing-title" className={text['heroTitle']}>
          Hand over <br />
          the list.
        </h2>
        <p className={`${text['lead']} ${styles['lead']}`}>
          Bring a CSV. Your first run can start today.
        </p>
        <LandingActions />
      </div>
      <div className={styles['wing']} aria-hidden="true">
        <span className={styles['dusk']} />
        <span className={styles['paper']} />
        <span className={styles['sky']} />
      </div>
    </section>
  );
}
