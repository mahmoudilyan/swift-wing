import type { ReactNode } from 'react';
import { CostChart } from './cost-chart.tsx';
import { CrashChart } from './crash-chart.tsx';
import styles from './guarantees.module.css';
import text from './landing.module.css';
import { SetupTerminal } from './setup-terminal.tsx';

type GuaranteeProps = {
  panel: ReactNode;
  title: string;
  children: ReactNode;
};

function Guarantee({ panel, title, children }: GuaranteeProps) {
  return (
    <div className={styles['column']}>
      {panel}
      <div className={styles['copy']}>
        <h3 className={text['itemTitle']}>{title}</h3>
        <p className={text['body']}>{children}</p>
      </div>
    </div>
  );
}

export function Guarantees() {
  return (
    <section
      id="features"
      tabIndex={-1}
      aria-labelledby="features-title"
      className={styles['guarantees']}
    >
      <h2 id="features-title" className={text['sectionTitle']}>
        Built for the run that goes wrong
      </h2>
      <div className={styles['columns']}>
        <Guarantee panel={<CostChart />} title="A waterfall with a spending limit">
          Every run asks its sources one at a time, up to a limit you set. Swiftwing pauses before
          the lookup that would go over.
        </Guarantee>
        <Guarantee panel={<CrashChart />} title="Crash recovery, to the row">
          Each step is saved before the next one starts. When a server restarts, the run carries on
          from the same row.
        </Guarantee>
        <Guarantee panel={<SetupTerminal />} title="Open source, on your servers">
          The code is public under AGPL-3.0. Host it yourself with one treg.io token, and keep every
          lead in your own database.
        </Guarantee>
      </div>
    </section>
  );
}
