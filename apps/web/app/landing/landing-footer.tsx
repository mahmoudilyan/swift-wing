import { Link } from 'react-router';
import styles from './closing.module.css';
import { LandingBrand } from './landing-brand.tsx';
import { licenseUrl, sourceUrl } from './landing-links.ts';

export function LandingFooter() {
  return (
    <footer className={styles['footer']}>
      <div className={styles['footerRow']}>
        <LandingBrand />
        <nav aria-label="Footer" className={styles['footerLinks']}>
          <Link to="#features">Features</Link>
          <Link to="#solutions">Solutions</Link>
          <a href={sourceUrl}>Source on GitHub</a>
          <a href={licenseUrl}>AGPL-3.0 license</a>
        </nav>
      </div>
    </footer>
  );
}
