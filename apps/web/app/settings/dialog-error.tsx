import { Notice } from '@swift-wing/ui';
import classes from './dialog-parts.module.css';

export function DialogError({ error }: { error: string | undefined }) {
  return (
    error !== undefined && (
      <div className={classes['error']}>
        <Notice isAnnounced title={error} />
      </div>
    )
  );
}
