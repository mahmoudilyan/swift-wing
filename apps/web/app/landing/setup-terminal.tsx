import styles from './guarantees.module.css';

const commands = [
  '$ gh repo clone mahmoudilyan/swift-wing',
  '$ cd swift-wing',
  '$ pnpm install',
  '# follow Setup in the README',
  '$ pnpm dev',
].join('\n');

const services = [
  'web     localhost:5173',
  'api     localhost:3001',
  'worker  waiting for rows',
].join('\n');

export function SetupTerminal() {
  return (
    <div className={`${styles['panel']} ${styles['terminal']}`}>
      <pre className={styles['commands']}>{commands}</pre>
      <pre className={styles['services']}>{services}</pre>
    </div>
  );
}
