import { describeSync, platformLabels } from '@swift-wing/shared';
import type { AudienceSync, AudienceSyncs } from '@swift-wing/shared';
import {
  Button,
  ColumnHeader,
  DataTable,
  LogoCell,
  StatusBadge,
  TableCell,
  TableRow,
} from '@swift-wing/ui';
import { Link } from 'react-router';
import { platformLogos } from '../connect/platform-logos.ts';
import { describeMoment } from '../describe-time.ts';
import type { Moments } from '../describe-time.ts';
import { formatNumber } from '../format-count.ts';
import { describeSyncLeftOut, describeSyncNote } from './describe-audience.ts';
import classes from './sync-history.module.css';

const columns = [
  { key: 'synced', width: 176 },
  { key: 'platform', width: 148 },
  { key: 'added', width: 84 },
  { key: 'removed', width: 92 },
  { key: 'leftOut', width: 92 },
  { key: 'result', width: 300 },
];

type SyncProps = { moments: Moments; sync: AudienceSync };

function Result({ sync }: Pick<SyncProps, 'sync'>) {
  const { badge, words } = describeSync(sync);
  return <StatusBadge status={badge}>{words}</StatusBadge>;
}

function SyncRow({ moments, sync }: SyncProps) {
  return (
    <TableRow>
      <TableCell>{describeMoment(sync.startedAt, moments)}</TableCell>
      <LogoCell logo={platformLogos[sync.platform]} name={platformLabels[sync.platform]} />
      <TableCell align="end">{formatNumber(sync.added)}</TableCell>
      <TableCell align="end">{formatNumber(sync.removed)}</TableCell>
      <TableCell align="end">{describeSyncLeftOut(sync)}</TableCell>
      <TableCell title={describeSync(sync).words}>
        <Result sync={sync} />
      </TableCell>
    </TableRow>
  );
}

type SyncHistoryProps = {
  history: AudienceSyncs;
  isOlder: boolean;
  moments: Moments;
};

export function SyncHistory({ history, isOlder, moments }: SyncHistoryProps) {
  const { olderBefore, syncs } = history;
  return (
    <div className={classes['root']}>
      <DataTable label="Syncs" columns={columns}>
        <thead>
          <tr>
            <ColumnHeader>Synced</ColumnHeader>
            <ColumnHeader>Platform</ColumnHeader>
            <ColumnHeader align="end">Added</ColumnHeader>
            <ColumnHeader align="end">Removed</ColumnHeader>
            <ColumnHeader align="end">Left out</ColumnHeader>
            <ColumnHeader>Result</ColumnHeader>
          </tr>
        </thead>
        <tbody>
          {syncs.map((sync) => (
            <SyncRow key={sync.id} sync={sync} moments={moments} />
          ))}
        </tbody>
      </DataTable>
      <h2 className={classes['phoneTitle']}>Syncs</h2>
      <ul role="list" aria-label="Syncs" className={classes['lines']}>
        {syncs.map((sync) => (
          <li key={sync.id} className={classes['line']}>
            <span className={classes['moment']}>{describeMoment(sync.startedAt, moments)}</span>
            <span className={classes['note']}>{describeSyncNote(sync)}</span>
            <Result sync={sync} />
          </li>
        ))}
      </ul>
      {syncs.length === 0 && <p className={classes['nothing']}>Nothing was synced yet.</p>}
      {(isOlder || olderBefore !== null) && (
        <div className={classes['more']}>
          {isOlder && (
            <Button component={Link} to="?">
              Show newest
            </Button>
          )}
          {olderBefore !== null && (
            <Button component={Link} to={`?before=${olderBefore}`}>
              Show older
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
