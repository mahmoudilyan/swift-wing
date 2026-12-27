import { EmptyState } from '@swift-wing/ui';
import { TextLink } from '../../components/text-action.tsx';
import classes from './bigger-screen.module.css';

export function BiggerScreen() {
  return (
    <div className={classes['root']}>
      <EmptyState
        level={1}
        title="Workflows are built on a bigger screen."
        actions={<TextLink to="/workflows">Back to workflows</TextLink>}
      >
        On a phone you can see how they do, turn them on and off, and send leads again.
      </EmptyState>
    </div>
  );
}
