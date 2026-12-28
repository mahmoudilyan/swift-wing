import { Button, Text } from '@swift-wing/ui';
import classes from './company-fields.module.css';

export const storeStartLabel = 'Stores on Salla and Zid in the Gulf';

export function StoreStart({ onStart }: { onStart: () => void }) {
  return (
    <section aria-label="Quick start" className={classes['start']}>
      <Text look="dense-note">Start with one press</Text>
      <Button icon="search" onClick={onStart}>
        {storeStartLabel}
      </Button>
    </section>
  );
}
