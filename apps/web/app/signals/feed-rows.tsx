import type { SignalHit } from '@swift-wing/shared';
import {
  DataTable,
  LoadingSignalRow,
  PhoneRow,
  PhoneRows,
  RowLink,
  signalColumns,
  SignalHeader,
  SignalRow,
  StatusBadge,
  VisuallyHidden,
} from '@swift-wing/ui';
import { Link } from 'react-router';
import { TextLink } from '../components/text-action.tsx';
import type { Moments } from '../describe-time.ts';
import { describeRow, lowerFirst } from './describe-signals.ts';
import { feedAddress } from './signals-bar.tsx';

type FeedRowsProps = {
  hits: readonly SignalHit[];
  moments: Moments;
  openHitId: string | undefined;
  search: string;
};

function writeHitAddress(id: string, search: string) {
  return { pathname: `${feedAddress}/hits/${id}`, search };
}

function FeedRow({
  hit,
  moments,
  openHitId,
  search,
}: Omit<FeedRowsProps, 'hits'> & { hit: SignalHit }) {
  const { fix, ...row } = describeRow(hit, moments);
  const isSelected = openHitId === hit.id;
  return (
    <SignalRow
      {...row}
      isSelected={isSelected}
      link={(company) => (
        <RowLink
          component={Link}
          to={writeHitAddress(hit.id, search)}
          preventScrollReset
          aria-current={isSelected ? 'true' : undefined}
        >
          {company}
        </RowLink>
      )}
      fix={
        fix !== null && (
          <TextLink to={fix.to} aria-label={`${fix.words}, ${row.words}`}>
            {fix.words}
          </TextLink>
        )
      }
    />
  );
}

function PhoneFeedRow({ hit, moments, search }: Omit<FeedRowsProps, 'hits'> & { hit: SignalHit }) {
  const { company, event, status, time, words } = describeRow(hit, moments);
  return (
    <PhoneRow
      component={Link}
      to={writeHitAddress(hit.id, search)}
      title={company}
      note={`${event}, ${/^\d/.test(time) ? time : lowerFirst(time)}`}
      state={<StatusBadge status={status}>{words}</StatusBadge>}
    />
  );
}

export function FeedRows({ hits, ...rest }: FeedRowsProps) {
  return (
    <>
      <DataTable label="Signals" columns={signalColumns}>
        <SignalHeader />
        <tbody>
          {hits.map((hit) => (
            <FeedRow key={hit.id} hit={hit} {...rest} />
          ))}
        </tbody>
      </DataTable>
      {hits.length > 0 && (
        <PhoneRows label="Signals">
          {hits.map((hit) => (
            <PhoneFeedRow key={hit.id} hit={hit} {...rest} />
          ))}
        </PhoneRows>
      )}
    </>
  );
}

const loadingRows = Array.from({ length: 12 }, (_, index) => index);

export function LoadingFeed() {
  return (
    <>
      <VisuallyHidden role="status">Loading signals</VisuallyHidden>
      <DataTable label="Signals" columns={signalColumns}>
        <SignalHeader />
        <tbody>
          {loadingRows.map((index) => (
            <LoadingSignalRow key={index} index={index} />
          ))}
        </tbody>
      </DataTable>
    </>
  );
}
