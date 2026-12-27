import { HeroCards } from './hero-cards.tsx';
import { HeroHistory } from './hero-history.tsx';
import styles from './hero-scene.module.css';
import { HeroSheet } from './hero-sheet.tsx';

export function HeroScene() {
  return (
    <div className={styles['scene']}>
      <HeroHistory />
      <span className={styles['cellToHistory']} />
      <HeroSheet />
      <span className={styles['cardToCell']} />
      <HeroCards />
    </div>
  );
}
