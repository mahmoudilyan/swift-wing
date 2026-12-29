import { offeredSignalKinds, signalWatches } from '@swift-wing/shared';
import type { SignalKind, SignalOptions } from '@swift-wing/shared';
import { SignalChoice } from '@swift-wing/ui';
import { Link } from 'react-router';
import { notSetUp } from '../connect/describe-accounts.ts';
import { describeAge } from '../describe-time.ts';
import type { Moments } from '../describe-time.ts';
import { formatCount, formatNumber } from '../format-count.ts';
import { describePrice, lowerFirst, signalKindPlaces } from './describe-signals.ts';
import classes from './signal-form.module.css';
import { newSignalAddress, scriptAddress } from './signals-bar.tsx';

export function describeSites(sites: SignalOptions['sites'], moments: Moments) {
  const [site, ...others] = sites;
  if (site === undefined) {
    return 'Needs one line of code on your website.';
  }
  if (others.length > 0) {
    return `Watches ${formatCount(sites.length, 'website')}.`;
  }
  return site.lastVisitAt === null
    ? `${site.domain} waits for its first visit.`
    : `${site.domain} is live, last visit ${lowerFirst(describeAge(site.lastVisitAt, moments))}.`;
}

type Need = NonNullable<SignalOptions['kinds'][number]['needs']>;

function describeNeed(needs: Need, kind: SignalKind) {
  switch (needs) {
    case 'website':
      return { to: scriptAddress, note: 'Needs the script on your website', end: 'Set it up' };
    case 'list':
      return {
        to: '/lists/new',
        note:
          signalWatches[kind] === 'list'
            ? 'Needs a list with companies'
            : 'Needs a list for new leads',
        end: 'Make a list',
      };
    case 'calendly':
      return { to: writeAddress(kind), note: 'Needs your Calendly account', end: 'Connect' };
    case 'server':
      return { to: writeAddress(kind), note: notSetUp, end: 'See why' };
  }
}

function writeAddress(kind: SignalKind) {
  return `${newSignalAddress}/${signalKindPlaces[kind].slug}`;
}

function KindChoice({ kinds, kind }: Pick<SignalOptions, 'kinds'> & { kind: SignalKind }) {
  const { icon, note, title } = signalKindPlaces[kind];
  const { inUse = 0, needs = null } = kinds.find((option) => option.kind === kind) ?? {};
  if (needs !== null) {
    return (
      <SignalChoice
        component={Link}
        {...describeNeed(needs, kind)}
        icon={icon}
        name={title}
        isLocked
      />
    );
  }
  return (
    <SignalChoice
      component={Link}
      to={writeAddress(kind)}
      icon={icon}
      name={title}
      note={note}
      end={inUse === 0 ? describePrice(kind) : `${formatNumber(inUse)} in use`}
    />
  );
}

type GroupProps = Pick<SignalOptions, 'kinds'> & {
  id: string;
  title: string;
  text: string;
  watches: (typeof signalWatches)[SignalKind];
};

function ChoiceGroup({ id, kinds, text, title, watches }: GroupProps) {
  const shown = offeredSignalKinds.filter((kind) => signalWatches[kind] === watches);
  if (shown.length === 0) {
    return null;
  }
  return (
    <section aria-labelledby={id} className={classes['choiceGroup']}>
      <div>
        <h2 id={id} className={classes['choiceTitle']}>
          {title}
        </h2>
        <p className={classes['text']}>{text}</p>
      </div>
      <div className={classes['choices']}>
        {shown.map((kind) => (
          <KindChoice key={kind} kind={kind} kinds={kinds} />
        ))}
      </div>
    </section>
  );
}

type ChoosePageProps = Pick<SignalOptions, 'kinds' | 'sites'> & { moments: Moments };

export function ChoosePage({ kinds, moments, sites }: ChoosePageProps) {
  return (
    <div className={classes['choiceGroups']}>
      <ChoiceGroup
        id="on-your-website"
        title="On your website"
        text={describeSites(sites, moments)}
        watches="website"
        kinds={kinds}
      />
      <ChoiceGroup
        id="a-company-does-something"
        title="A company does something"
        text="Watches the companies in a list."
        watches="list"
        kinds={kinds}
      />
      <ChoiceGroup
        id="in-your-accounts"
        title="In an account you use"
        text="Reads what happens there and changes nothing."
        watches="account"
        kinds={kinds}
      />
    </div>
  );
}
