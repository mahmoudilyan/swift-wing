import { formatCredits } from '@swift-wing/shared';
import { Icon } from '@swift-wing/ui';
import { TextLink } from '../../components/text-action.tsx';
import { describeStatusBar, describeTestStatus } from '../describe-status-bar.ts';
import { summariseTest } from '../describe-test.ts';
import { useBuilderPage } from './builder-context.ts';
import type { Builder } from './builder-context.ts';
import classes from './builder.module.css';

function describe({ clock, definition, names, test, workflow }: Builder) {
  if (test.result !== null) {
    const { creditMicros } = test.result;
    return {
      words: describeTestStatus(
        summariseTest(test.run?.definition ?? definition, test.result, names),
      ),
      credits: `${formatCredits(creditMicros)} used`,
    };
  }
  return workflow === null
    ? null
    : {
        words: describeStatusBar({ workflow, names, clock }),
        credits: `${formatCredits(workflow.statistics.creditMicros)} used this month`,
      };
}

export function BuilderStatus() {
  const described = describe(useBuilderPage());
  if (described === null) {
    return null;
  }
  const { credits, words } = described;
  return (
    <div className={classes['status']}>
      <div className={classes['state']} data-failed={words.icon === 'failed' ? true : undefined}>
        <Icon name={words.icon} isSpinning={words.icon === 'running'} />
        <span role="status" className={classes['stateTitle']}>
          {words.title}
        </span>
        <span>{words.text}</span>
        {words.canGetCredits === true && <TextLink to="/settings/plan">Get more credits</TextLink>}
      </div>
      <span>{credits}</span>
    </div>
  );
}
