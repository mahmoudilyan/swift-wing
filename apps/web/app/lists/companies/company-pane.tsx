import type { CompanyQuery } from '@swift-wing/shared';
import {
  Button,
  ColumnHeader,
  DataTable,
  Icon,
  Skeleton,
  TableCell,
  TableRow,
  VisuallyHidden,
} from '@swift-wing/ui';
import paneClasses from '../builder/match-pane.module.css';
import classes from './company-pane.module.css';
import {
  chooseExamples,
  describeMatchCount,
  describeNobody,
  describeNumber,
  describeParts,
  explainUpTo,
} from './describe-companies.ts';
import type { CompanyExample, CompanyMatch } from './describe-companies.ts';
import type { CompanyBuilder } from './use-company-builder.ts';

type PaneProps = { builder: CompanyBuilder };

const tableLabel = 'Some of the companies';
const noCountry = 'Not known';
const skeletonRows = Array.from({ length: 10 }, (_, index) => index);

function ExampleTable({ examples }: { examples: readonly CompanyExample[] | null }) {
  return (
    <DataTable
      label={tableLabel}
      columns={[
        { key: 'company', width: 212 },
        { key: 'country', width: 140 },
        { key: 'uses', width: 160 },
      ]}
    >
      <thead>
        <tr>
          <ColumnHeader>Company</ColumnHeader>
          <ColumnHeader>Country</ColumnHeader>
          <ColumnHeader>Uses</ColumnHeader>
        </tr>
      </thead>
      <tbody>
        {examples?.map(({ country, domain, name, uses }) => (
          <TableRow key={domain}>
            <TableCell look="name" title={`${name}, ${domain}`}>
              <bdi>{name}</bdi>
            </TableCell>
            <TableCell>{country ?? noCountry}</TableCell>
            <TableCell>{uses}</TableCell>
          </TableRow>
        )) ??
          skeletonRows.map((row) => (
            <TableRow key={row}>
              {['65%', '60%', '45%'].map((width) => (
                <TableCell key={width}>
                  <Skeleton width={width} height="0.75rem" />
                </TableCell>
              ))}
            </TableRow>
          ))}
      </tbody>
    </DataTable>
  );
}

function ExampleList({ examples }: { examples: readonly CompanyExample[] }) {
  return (
    <ul role="list" aria-label={tableLabel} className={paneClasses['list']}>
      {examples.map(({ country, domain, name, uses }) => (
        <li key={domain} className={paneClasses['person']}>
          <span className={paneClasses['name']}>
            <bdi>{name}</bdi>
          </span>
          <span>{[country ?? 'Country not known', uses].join(', ')}</span>
        </li>
      ))}
    </ul>
  );
}

function CountLine({ builder: { matchState, total } }: PaneProps) {
  if (total === null) {
    return matchState.phase === 'counting' ? <Counting /> : null;
  }
  const isCounting = matchState.phase === 'counting';
  return (
    <>
      <span className={paneClasses['count']} data-old={isCounting ? '' : undefined}>
        {describeNumber(total)}
      </span>
      {isCounting ? (
        <Counting />
      ) : (
        <span>{total.count === 1 ? `${total.noun.one} matches` : `${total.noun.many} match`}</span>
      )}
    </>
  );
}

function Counting() {
  return (
    <span className={paneClasses['counting']}>
      <Icon name="running" isSpinning />
      Counting
    </span>
  );
}

function describeSilence({ isOff, matchState }: CompanyBuilder) {
  if (isOff) {
    return 'Finding companies is not set up on this server.';
  }
  if (matchState.phase === 'failed') {
    return matchState.message ?? 'We could not count the companies.';
  }
  return matchState.phase === 'idle' ? 'Choose a tool to see which companies use it.' : undefined;
}

type FoundProps = { isOld: boolean; match: CompanyMatch; query: CompanyQuery };

function Found({ isOld, match, query }: FoundProps) {
  const examples = chooseExamples(query, match);
  const upTo = explainUpTo(query, match);
  const parts = describeParts(query, match);
  return (
    <div className={isOld ? paneClasses['old'] : undefined}>
      <div className={classes['notes']}>
        {parts !== undefined && <p className={classes['parts']}>{parts}</p>}
        <p>Each website is checked before you pay. Companies that are gone are left out.</p>
        {upTo !== '' && <p>{upTo}</p>}
      </div>
      {examples.length > 0 && (
        <>
          <ExampleTable examples={examples} />
          <ExampleList examples={examples} />
        </>
      )}
    </div>
  );
}

function Nobody({ builder, match, query }: PaneProps & Omit<FoundProps, 'isOld'>) {
  const canAddUnknown = !query.includeUnknownCountry && match.unknownCountryCount > 0;
  return (
    <div className={paneClasses['advice']}>
      <h2 className={paneClasses['adviceTitle']}>No company matches</h2>
      <p>{describeNobody(query, match)}</p>
      {canAddUnknown && (
        <div>
          <Button
            onClick={() => {
              builder.change({ includesUnknown: true });
            }}
          >
            Add companies with no country
          </Button>
        </div>
      )}
    </div>
  );
}

function PaneBody({ builder }: PaneProps) {
  const { matchState, query, total } = builder;
  const isCounting = matchState.phase === 'counting';
  if (isCounting && matchState.match === null) {
    return (
      <div className={paneClasses['old']} inert>
        <ExampleTable examples={null} />
      </div>
    );
  }
  if (!('match' in matchState) || matchState.match === null || query === null || total === null) {
    return null;
  }
  const { match } = matchState;
  return total.count === 0 && !isCounting ? (
    <Nobody builder={builder} match={match} query={query} />
  ) : (
    <Found isOld={isCounting} match={match} query={query} />
  );
}

function describeSettled({ match, query, total }: CompanyBuilder) {
  if (match === null || query === null || total === null) {
    return '';
  }
  return total.count === 0
    ? `${describeMatchCount(total)}. ${describeNobody(query, match)}`
    : [describeMatchCount(total), describeParts(query, match)]
        .filter((part) => part !== undefined)
        .join('. ');
}

export function CompanyPane({ builder }: PaneProps) {
  const { askAgain, matchState } = builder;
  const silence = describeSilence(builder);
  const isRetriable = matchState.phase === 'failed' && matchState.message === null;
  return (
    <section aria-label="Who matches" className={paneClasses['root']}>
      <div tabIndex={-1} data-match-count="" className={paneClasses['head']}>
        <CountLine builder={builder} />
        {silence !== undefined && <span>{silence}</span>}
        {isRetriable && <Button onClick={askAgain}>Try again</Button>}
      </div>
      <VisuallyHidden role="status">
        {matchState.phase === 'settled' ? describeSettled(builder) : (silence ?? '')}
      </VisuallyHidden>
      <PaneBody builder={builder} />
    </section>
  );
}
