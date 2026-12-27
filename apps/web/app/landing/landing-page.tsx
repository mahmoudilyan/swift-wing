import { Closing } from './closing.tsx';
import { Guarantees } from './guarantees.tsx';
import { Hero } from './hero.tsx';
import { HowItWorks } from './how-it-works.tsx';
import { LandingFooter } from './landing-footer.tsx';
import styles from './landing.module.css';

export function LandingPage() {
  return (
    <div className={styles['page']}>
      <main>
        <Hero />
        <Guarantees />
        <HowItWorks />
        <Closing />
      </main>
      <LandingFooter />
    </div>
  );
}
