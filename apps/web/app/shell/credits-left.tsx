import { Meter } from '@swift-wing/ui';
import classes from './credits-left.module.css';
import { describeCredits } from './describe-credits.ts';
import { useWorkspaceSummary } from './workspace-summary.tsx';

export function CreditsLeft() {
  const { label, share } = describeCredits(useWorkspaceSummary().credits);
  return (
    <div className={classes['root']}>
      <span>{label}</span>
      {share !== null && <Meter share={share} />}
    </div>
  );
}
