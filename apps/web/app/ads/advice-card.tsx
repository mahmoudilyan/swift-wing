import { Button } from '@swift-wing/ui';
import { Link } from 'react-router';
import classes from './advice-card.module.css';

type AdviceCardProps = { action: string; children: string; isWide?: boolean; to: string };

export function AdviceCard({ action, children, isWide = false, to }: AdviceCardProps) {
  return (
    <div className={classes['root']} data-wide={isWide ? true : undefined}>
      <p className={classes['text']}>{children}</p>
      <Button icon="mail" component={Link} to={to}>
        {action}
      </Button>
    </div>
  );
}
