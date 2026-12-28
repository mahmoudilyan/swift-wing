import type { FocusEvent } from 'react';
import { HeroScene } from './hero-scene.tsx';
import styles from './hero.module.css';
import { LandingActions } from './landing-actions.tsx';
import { LandingNav } from './landing-nav.tsx';
import text from './landing.module.css';
import { usePinnedProgress } from './use-pinned-progress.ts';

const thresholds = [0.2] as const;

const captions = [
  {
    title: 'The sources',
    body: 'Asked one at a time. The first good answer ends the search, so the rest cost nothing.',
  },
  {
    title: 'Your list',
    body: 'One row per lead. Each cell fills in as its answer arrives.',
  },
  {
    title: 'Its run history',
    body: 'Every step is saved as it happens, so a crashed run picks up at its last one.',
  },
] as const;

function bringBackMessage({ currentTarget, target }: FocusEvent<HTMLElement>) {
  const section = currentTarget.closest('section');
  if (section?.dataset['stop'] !== undefined && target.matches(':focus-visible')) {
    section.scrollIntoView({ behavior: 'instant', block: 'start' });
  }
}

export function Hero() {
  const ref = usePinnedProgress(thresholds);
  return (
    <section ref={ref} aria-labelledby="hero-title" className={styles['hero']}>
      <div className={styles['pin']}>
        <LandingNav />
        <div className={styles['message']} onFocus={bringBackMessage}>
          <h1 id="hero-title" className={`${text['heroTitle']} ${styles['title']}`}>
            Lead enrichment <br />
            that finishes <br />
            the list.
          </h1>
          <p className={`${text['lead']} ${styles['promise']}`}>
            Swiftwing asks its data sources one at a time, stops at the first good answer, and picks
            up at the same row if a server fails.
          </p>
          <LandingActions />
        </div>
        <div className={styles['area']}>
          <div className={styles['stage']} aria-hidden="true">
            <HeroScene />
          </div>
          <ol className={styles['captions']}>
            {captions.map(({ title, body }) => (
              <li key={title}>
                <h2 className={text['itemTitle']}>{title}</h2>
                <p className={text['body']}>{body}</p>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
