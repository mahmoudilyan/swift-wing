import { formatCreditCount } from '@swift-wing/shared';
import type { TrackedSignal } from '@swift-wing/shared';
import {
  DataTable,
  listTrackedColumns,
  PhoneRow,
  PhoneRows,
  RowLink,
  StatusBadge,
  TrackedHeader,
  TrackedRow,
} from '@swift-wing/ui';
import { Link } from 'react-router';
import type { Moments } from '../describe-time.ts';
import { describeCheck, describeThen } from './describe-signals.ts';
import { feedAddress } from './signals-bar.tsx';
import type { useSignalSwitches } from './use-signal-switches.ts';

type TrackedRowsProps = {
  hasCredits: boolean;
  moments: Moments;
  signals: readonly TrackedSignal[];
  switches: ReturnType<typeof useSignalSwitches>;
};

export function TrackedRows({ hasCredits, moments, signals, switches }: TrackedRowsProps) {
  const rows = signals.map((signal) => ({
    signal,
    ...describeCheck(signal.check, moments),
    isOn: switches.isOn(signal),
    address: `${feedAddress}/${signal.id}`,
  }));
  return (
    <>
      <DataTable label="Tracked signals" columns={listTrackedColumns(hasCredits)}>
        <TrackedHeader hasCredits={hasCredits} />
        <tbody>
          {rows.map(({ address, isOn, signal, status, words }) => (
            <TrackedRow
              key={signal.id}
              name={signal.name}
              watches={signal.watches}
              actions={describeThen(signal)}
              hasNoActions={signal.actions.length === 0 && !signal.isDetached}
              isOn={isOn}
              isSwitchDisabled={switches.isTurning(signal.id)}
              onSwitch={(enabled) => void switches.turn(signal.id, enabled)}
              status={status}
              words={words}
              monthCount={signal.thisMonth}
              credits={hasCredits ? formatCreditCount(signal.creditMicros) : undefined}
              link={(name) => (
                <RowLink component={Link} to={address}>
                  {name}
                </RowLink>
              )}
            />
          ))}
        </tbody>
      </DataTable>
      {rows.length > 0 && (
        <PhoneRows label="Tracked signals">
          {rows.map(({ address, isOn, signal, status, words }) => (
            <PhoneRow
              key={signal.id}
              component={Link}
              to={address}
              title={signal.name}
              note={signal.watches}
              isMuted={!isOn}
              state={<StatusBadge status={status}>{words}</StatusBadge>}
            />
          ))}
        </PhoneRows>
      )}
    </>
  );
}
