import { describeMatched, describeTarget, platformLabels } from '@swift-wing/shared';
import {
  Button,
  ColumnHeader,
  DataTable,
  LogoCell,
  PhoneRow,
  PhoneRows,
  RowLink,
  StatusBadge,
  TableCell,
  TableRow,
} from '@swift-wing/ui';
import { Link } from 'react-router';
import { platformLogos } from '../connect/platform-logos.ts';
import { describeAge } from '../describe-time.ts';
import type { Moments } from '../describe-time.ts';
import { formatNumber } from '../format-count.ts';
import { describePhoneNote } from './audience-rows.ts';
import type { AudienceRow } from './audience-rows.ts';
import classes from './audience-table.module.css';

const columns = [
  { key: 'audience', width: 248 },
  { key: 'platform', width: 148 },
  { key: 'list', width: 264 },
  { key: 'leads', width: 92 },
  { key: 'matched', width: 140 },
  { key: 'status', width: 208 },
  { key: 'synced', width: 132 },
];

function Row({ moments, row }: { moments: Moments; row: AudienceRow }) {
  const { audience, target } = row;
  const { badge, words } = describeTarget(target);
  const label = platformLabels[target.platform];
  return (
    <TableRow>
      <TableCell look="name" title={audience.name}>
        <RowLink
          component={Link}
          to={`/ads/${audience.id}`}
          aria-label={`${audience.name}, ${label}`}
        >
          {audience.name}
        </RowLink>
      </TableCell>
      <LogoCell logo={platformLogos[target.platform]} name={label} />
      <TableCell look={audience.list?.isDeleted === false ? 'plain' : 'note'}>
        {audience.list?.name ?? ''}
      </TableCell>
      <TableCell align="end">{formatNumber(target.leadCount)}</TableCell>
      <TableCell align="end">{describeMatched(target)}</TableCell>
      <TableCell title={words}>
        <StatusBadge status={badge}>{words}</StatusBadge>
      </TableCell>
      <TableCell look="note">
        {target.lastSyncedAt === null ? '' : describeAge(target.lastSyncedAt, moments)}
      </TableCell>
    </TableRow>
  );
}

type AudienceTableProps = {
  moments: Moments;
  onShowAll: () => void;
  rows: readonly AudienceRow[];
};

export function AudienceTable({ moments, onShowAll, rows }: AudienceTableProps) {
  return (
    <>
      <DataTable label="Ad audiences" columns={columns}>
        <thead>
          <tr>
            <ColumnHeader>Audience</ColumnHeader>
            <ColumnHeader>Sent to</ColumnHeader>
            <ColumnHeader>From list</ColumnHeader>
            <ColumnHeader align="end">Leads</ColumnHeader>
            <ColumnHeader align="end">Matched</ColumnHeader>
            <ColumnHeader>Status</ColumnHeader>
            <ColumnHeader>Last sync</ColumnHeader>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <Row key={row.target.id} row={row} moments={moments} />
          ))}
        </tbody>
      </DataTable>
      <PhoneRows label="Ad audiences">
        {rows.map(({ audience, target }) => {
          const { badge, words } = describeTarget(target);
          return (
            <PhoneRow
              key={target.id}
              component={Link}
              to={`/ads/${audience.id}`}
              title={audience.name}
              note={describePhoneNote(target)}
              state={<StatusBadge status={badge}>{words}</StatusBadge>}
            />
          );
        })}
      </PhoneRows>
      {rows.length === 0 && (
        <div className={classes['nothing']}>
          <p>No audience matches this.</p>
          <Button onClick={onShowAll}>Show all audiences</Button>
        </div>
      )}
    </>
  );
}
