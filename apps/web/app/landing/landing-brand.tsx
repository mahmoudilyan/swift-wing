import { Brand } from '@swift-wing/ui';
import { Link } from 'react-router';
import styles from './landing-nav.module.css';

export function LandingBrand() {
  return (
    <Link to="/" className={styles['brand']}>
      <Brand look="large" />
    </Link>
  );
}
