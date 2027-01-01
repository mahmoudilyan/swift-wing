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
import { describeCount, describeSettledMatch, describeWords } from './describe-match.ts';
import type { Advice, Match, Person } from './describe-match.ts';
import classes from './match-pane.module.css';
import type { Builder } from './use-builder.ts';

const skeletonRows = Array.from({ length: 14 }, (_, index) => index);
const noLeads = 'You have no leads yet. Search for new people, or import a CSV.';
const searchIsOff = 'Finding people is not set up on this server.';
const nobodyAtFirst =
  'Nobody new at the first company fits the other rules. The other companies are looked in when you create the list.';
const allLeftOut =
  'The first people who match are already in your lists. New ones are added when you create the list.';

function PeopleTable({ people }: { people: readonly Person[] | null }) {
  return (
    <DataTable
      label="The first who match"
      columns={[
        { key: 'name', width: 152 },
        { key: 'job-title', width: 188 },
        { key: 'company', width: 172 },
      ]}
    >
      <thead>
        <tr>
          <ColumnHeader>Name</ColumnHeader>
          <ColumnHeader>Job title</ColumnHeader>
          <ColumnHeader>Company</ColumnHeader>
        </tr>
      </thead>
      <tbody>
        {people?.map(({ company, jobTitle, name }, index) => (
          <TableRow key={index}>
            <TableCell look="name">{name}</TableCell>
            <TableCell>{jobTitle}</TableCell>
            <TableCell>{company}</TableCell>
          </TableRow>
        )) ??
          skeletonRows.map((row) => (
            <TableRow key={row}>
              {['60%', '70%', '65%'].map((width) => (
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

function PeopleList({ people }: { people: readonly Person[] }) {
  return (
    <ul role="list" aria-label="The first who match" className={classes['list']}>
      {people.map(({ company, jobTitle, name }, index) => (
        <li key={index} className={classes['person']}>
          <span className={classes['name']}>{name}</span>
          <span>
            {[jobTitle, company].filter((part) => part !== '' && part !== name).join(', ')}
          </span>
        </li>
      ))}
    </ul>
  );
}

function People({ people }: Pick<Match, 'people'>) {
  return people.length === 0 ? null : (
    <>
      <PeopleTable people={people} />
      <PeopleList people={people} />
    </>
  );
}

type NobodyProps = Pick<Builder, 'findCompanies' | 'ownTools'> & {
  advice: Advice;
  onTakeOut: (id: string) => void;
};

function Nobody({ advice, findCompanies, onTakeOut, ownTools }: NobodyProps) {
  const { removal, text, title } = advice;
  return (
    <div className={classes['advice']}>
      <h2 className={classes['adviceTitle']}>{title}</h2>
      <p>{text}</p>
      {removal !== null && (
        <div>
          <Button
            onClick={() => {
              onTakeOut(removal.id);
            }}
          >
            {removal.label}
          </Button>
        </div>
      )}
      {ownTools !== null && (
        <>
          <p>
            {ownTools.label} can be found under Companies, with the phone and email on their
            websites.
          </p>
          <div>
            <Button
              onClick={() => {
                findCompanies(ownTools.slugs);
              }}
            >
              Look under Companies
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

function CountLine({ builder: { matchState, source } }: { builder: Builder }) {
  if (matchState.phase === 'counting') {
    const { match } = matchState;
    return (
      <>
        {match !== null && (
          <span className={classes['count']} data-old="">
            {describeCount(match)}
          </span>
        )}
        <span className={classes['counting']}>
          <Icon name="running" isSpinning />
          Counting
        </span>
      </>
    );
  }
  return matchState.phase === 'settled' ? (
    <>
      <span className={classes['count']}>{describeCount(matchState.match)}</span>
      <span>{describeWords(matchState.match, source)}</span>
    </>
  ) : null;
}

function describeSilence({ isBlocked, matchState, source }: Builder) {
  if (isBlocked) {
    return source === 'people' ? searchIsOff : noLeads;
  }
  if (matchState.phase === 'failed') {
    return matchState.message ?? 'We could not count the people.';
  }
  return matchState.phase === 'idle' ? 'Add a rule to see who matches.' : undefined;
}

function MatchBody({ builder }: { builder: Builder }) {
  const { advice, change, findCompanies, matchState, ownTools } = builder;
  if (matchState.phase === 'counting') {
    const people = matchState.match?.people ?? null;
    return (
      <div className={classes['old']} inert={people === null}>
        {people === null ? <PeopleTable people={null} /> : <People people={people} />}
      </div>
    );
  }
  if (matchState.phase !== 'settled') {
    return null;
  }
  if (advice !== null) {
    return (
      <Nobody
        advice={advice}
        findCompanies={findCompanies}
        ownTools={ownTools}
        onTakeOut={(id) => {
          change({ kind: 'take-out', id, isAdvised: true });
        }}
      />
    );
  }
  const { companyCount, matchCount, people } = matchState.match;
  return people.length === 0 && matchCount > 0 ? (
    <p className={classes['silence']}>{companyCount === null ? allLeftOut : nobodyAtFirst}</p>
  ) : (
    <People people={people} />
  );
}

export function MatchPane({ builder }: { builder: Builder }) {
  const { advice, askAgain, matchState, source } = builder;
  const silence = describeSilence(builder);
  const isRetriable = matchState.phase === 'failed' && matchState.message === null;
  return (
    <section aria-label="Who matches" className={classes['root']}>
      <div tabIndex={-1} data-match-count="" className={classes['head']}>
        <CountLine builder={builder} />
        {silence !== undefined && <span>{silence}</span>}
        {isRetriable && <Button onClick={askAgain}>Try again</Button>}
      </div>
      <VisuallyHidden role="status">
        {matchState.phase === 'settled'
          ? describeSettledMatch(matchState.match, advice, source)
          : (silence ?? '')}
      </VisuallyHidden>
      <MatchBody builder={builder} />
    </section>
  );
}
