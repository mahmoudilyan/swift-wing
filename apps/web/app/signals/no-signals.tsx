import type { SignalKind, SignalOptions } from '@swift-wing/shared';
import { Button, Icon } from '@swift-wing/ui';
import type { IconName } from '@swift-wing/ui';
import { Link } from 'react-router';
import { signalKindPlaces } from './describe-signals.ts';
import { newSignalAddress, scriptAddress } from './signals-bar.tsx';
import classes from './signals.module.css';

type Way = { kind: SignalKind; name: string; note: string; icon: IconName; button: string };

const ways: readonly Way[] = [
  {
    kind: 'page_viewed',
    name: 'Who visits your website',
    note: 'One line of code. No credits',
    icon: 'website',
    button: 'Choose a page',
  },
  {
    kind: 'form_sent',
    name: 'Who sends you a form',
    note: 'Reads the work email they type. No credits',
    icon: 'form',
    button: 'Choose a form',
  },
  {
    kind: 'technology_changed',
    name: 'Who starts or stops using a tool',
    note: 'Watches the companies in a list. No credits',
    icon: 'tool',
    button: 'Choose a list',
  },
];

function findPlace(kind: SignalKind, kinds: SignalOptions['kinds']) {
  const needs = kinds.find((option) => option.kind === kind)?.needs;
  if (needs === 'website') {
    return { to: scriptAddress, words: 'Set up the script' };
  }
  return needs === 'list'
    ? { to: '/lists/new', words: 'Make a list' }
    : { to: `${newSignalAddress}/${signalKindPlaces[kind].slug}`, words: undefined };
}

export function NoSignals({ kinds }: Pick<SignalOptions, 'kinds'>) {
  return (
    <div className={classes['empty']}>
      <div className={classes['emptyBox']}>
        <div>
          <h2 className={classes['emptyTitle']}>Hear when a company is worth a call</h2>
          <p className={classes['emptyText']}>
            A signal is something you want to know about, such as a visit to your pricing page or a
            store that starts using a tool. Swiftwing watches for it, then does the next step for
            you.
          </p>
        </div>
        <ul role="list" className={classes['ways']}>
          {ways.map(({ button, icon, kind, name, note }) => {
            const { to, words = button } = findPlace(kind, kinds);
            return (
              <li key={kind} className={classes['way']}>
                <span className={classes['wayWords']}>
                  <Icon name={icon} />
                  <span className={classes['wayName']}>{name}</span>
                  <span className={classes['wayNote']}>{note}</span>
                </span>
                <Button component={Link} to={to} aria-label={`${words}: ${name}`}>
                  {words}
                </Button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
