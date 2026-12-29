import { Button, IconButton, Notice, PageBar, SegmentedControl, ViewBar } from '@swift-wing/ui';
import { useMediaQuery } from '@mantine/hooks';
import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Link, useNavigate, useNavigation } from 'react-router';
import classes from './signals.module.css';

export const feedAddress = '/signals';
export const trackedAddress = '/signals/tracked';
export const newSignalAddress = '/signals/new';
export const scriptAddress = '/settings/website-script';

const phoneScreen = '(max-width: 47.99em)';

const views = [
  { value: feedAddress, label: 'What happened' },
  { value: trackedAddress, label: 'What you track' },
];

function BarActions() {
  return (
    <>
      <Button icon="website" component={Link} to={scriptAddress}>
        Website script
      </Button>
      <Button variant="primary" icon="plus" component={Link} to={newSignalAddress}>
        New signal
      </Button>
    </>
  );
}

function PhoneActions({ isOpen, onToggle }: { isOpen: boolean; onToggle: () => void }) {
  return (
    <>
      <IconButton
        size="phone"
        icon="filter"
        label="Search and filter"
        aria-expanded={isOpen}
        onClick={onToggle}
      />
      <IconButton
        size="phone"
        icon="plus"
        label="New signal"
        component={Link}
        to={newSignalAddress}
      />
    </>
  );
}

type SignalsBarProps = {
  view: typeof feedAddress | typeof trackedAddress;
  count: string | undefined;
  note: ReactNode;
  isNarrowed: boolean;
  children: ReactNode;
};

export function SignalsBar({ children, count, isNarrowed, note, view }: SignalsBarProps) {
  const navigate = useNavigate();
  const { location: next } = useNavigation();
  const wanted = views.find(({ value }) => value === next?.pathname)?.value ?? view;
  const [isAsked, setIsAsked] = useState(false);
  const isPhone = useMediaQuery(phoneScreen, false);
  const controls = useRef<HTMLDivElement>(null);
  const isOpen = isAsked || isNarrowed || view === trackedAddress;

  function toggle() {
    flushSync(() => {
      setIsAsked(!isOpen);
    });
    controls.current?.querySelector<HTMLElement>('input:checked')?.focus();
  }

  return (
    <>
      <PageBar
        title="Signals"
        count={count}
        actions={<BarActions />}
        phoneAction={<PhoneActions isOpen={isOpen} onToggle={toggle} />}
      />
      <div ref={controls} className={classes['controls']} data-open={isOpen || undefined}>
        <ViewBar note={note}>
          <div className={classes['viewSwitch']}>
            <SegmentedControl
              label="View"
              isWide={isPhone}
              options={views}
              value={wanted}
              onChange={(next) => void navigate(next)}
            />
          </div>
          {children}
        </ViewBar>
      </div>
    </>
  );
}

export function EmptySignalsBar() {
  return <PageBar title="Signals" />;
}

export function FailedNotice({ title, text }: { title: string; text?: string | undefined }) {
  return (
    <Notice isAnnounced title={title}>
      {text}
    </Notice>
  );
}
