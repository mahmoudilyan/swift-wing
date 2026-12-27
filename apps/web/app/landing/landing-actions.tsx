import { Show } from '@clerk/react-router';
import { LandingButton } from '@swift-wing/ui';
import { Link } from 'react-router';
import styles from './landing-actions.module.css';
import { sourceUrl } from './landing-links.ts';

export function LandingActions() {
  return (
    <div className={styles['actions']}>
      <Show when="signed-out">
        <LandingButton component={Link} to="/sign-up">
          Start enriching
        </LandingButton>
      </Show>
      <Show when="signed-in">
        <LandingButton component={Link} to="/lists">
          Open your lists
        </LandingButton>
      </Show>
      <LandingButton href={sourceUrl} variant="outline">
        View the source
      </LandingButton>
    </div>
  );
}
