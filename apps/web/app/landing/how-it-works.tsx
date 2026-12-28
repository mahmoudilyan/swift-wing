import styles from './how-it-works.module.css';
import { HowTable } from './how-table.tsx';
import text from './landing.module.css';
import { usePinnedProgress } from './use-pinned-progress.ts';

const thresholds = [0.25, 0.5, 0.75] as const;

const steps = [
  {
    title: 'Drop in a list',
    body: 'Upload a CSV or search for people. Each person becomes a row.',
  },
  {
    title: 'Pick what to find',
    body: 'Choose a column, such as work email, and set the most the run may spend.',
  },
  {
    title: 'Get the answers',
    body: 'The first good answer fills the cell. You see each lead’s cost, misses included.',
  },
  {
    title: 'Walk away',
    body: 'Timeouts retry and crashes resume, whether you are watching or not.',
  },
] as const;

export function HowItWorks() {
  const ref = usePinnedProgress(thresholds);
  return (
    <section
      ref={ref}
      id="solutions"
      tabIndex={-1}
      aria-labelledby="solutions-title"
      className={styles['section']}
    >
      <div className={styles['pin']}>
        <div className={styles['intro']}>
          <h2 id="solutions-title" className={text['sectionTitle']}>
            Watch a list finish itself
          </h2>
          <p className={`${text['lead']} ${styles['introLead']}`}>
            Six sample leads, three data sources, and one crash along the way.
          </p>
        </div>
        <ol className={styles['steps']}>
          {steps.map(({ title, body }) => (
            <li key={title} className={styles['step']}>
              <h3 className={text['itemTitle']}>{title}</h3>
              <p className={text['body']}>{body}</p>
            </li>
          ))}
        </ol>
        <HowTable />
      </div>
    </section>
  );
}
