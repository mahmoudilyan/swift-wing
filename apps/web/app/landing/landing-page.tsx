import { useEffect } from 'react';
import { useLocation } from 'react-router';
import { Closing } from './closing.tsx';
import { Guarantees } from './guarantees.tsx';
import { Hero } from './hero.tsx';
import { HowItWorks } from './how-it-works.tsx';
import { LandingFooter } from './landing-footer.tsx';
import styles from './landing.module.css';

function useSectionFocus() {
  const location = useLocation();

  useEffect(() => {
    document.getElementById(location.hash.slice(1))?.focus({ preventScroll: true });
  }, [location]);
}

export function LandingPage() {
  useSectionFocus();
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
