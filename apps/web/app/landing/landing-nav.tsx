import { Show } from '@clerk/react-router';
import { LandingButton } from '@swift-wing/ui';
import { Link } from 'react-router';
import { LandingBrand } from './landing-brand.tsx';
import styles from './landing-nav.module.css';

export function LandingNav() {
  return (
    <div className={styles['bar']}>
      <LandingBrand />
      <nav aria-label="Main" className={styles['links']}>
        <a href="#features" className={styles['link']}>
          Features
        </a>
        <a href="#solutions" className={styles['link']}>
          Solutions
        </a>
        <Show when="signed-out">
          <LandingButton
            component={Link}
            to="/sign-in"
            variant="paper"
            className={styles['button']}
          >
            Sign in
          </LandingButton>
        </Show>
        <Show when="signed-in">
          <LandingButton component={Link} to="/lists" variant="paper" className={styles['button']}>
            Open your lists
          </LandingButton>
        </Show>
      </nav>
    </div>
  );
}
