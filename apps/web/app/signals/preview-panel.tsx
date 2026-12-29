import type { SignalPreview } from '@swift-wing/shared';
import { Button, FactList, FactRow, Skeleton } from '@swift-wing/ui';
import { useState } from 'react';
import { TextButton } from '../components/text-action.tsx';
import { formatNumber } from '../format-count.ts';
import { describeAdvice, describeExample, describeOften, listCosts } from './describe-preview.ts';
import { relaxDraft } from './signal-draft.ts';
import classes from './signal-form.module.css';
import type { SignalForm } from './use-signal-form.ts';

const fewExamples = 7;

function Examples({ companies }: Pick<SignalPreview, 'companies'>) {
  const [showsAll, setShowsAll] = useState(false);
  const counted = companies.filter(({ heldFor }) => heldFor === null);
  const shown = showsAll ? counted : counted.slice(0, fewExamples);
  if (counted.length === 0) {
    return null;
  }
  return (
    <>
      <ul role="list" aria-label="Companies" className={classes['examples']}>
        {shown.map(({ domain, facts, happenedAt, name }) => (
          <li key={`${domain} ${happenedAt}`} className={classes['example']}>
            <bdi>{name === '' ? domain : name}</bdi>
            <bdi className={classes['fact']}>{describeExample(facts)}</bdi>
          </li>
        ))}
      </ul>
      {shown.length < counted.length && (
        <div>
          <TextButton
            onClick={() => {
              setShowsAll(true);
            }}
          >
            {`See all ${formatNumber(counted.length)}`}
          </TextButton>
        </div>
      )}
    </>
  );
}

function ShutOutCard({ form, preview: { shutOut } }: { form: SignalForm; preview: SignalPreview }) {
  if (shutOut === null) {
    return null;
  }
  const { button, text, title } = describeAdvice(shutOut, form.draft.times);
  return (
    <div className={classes['box']}>
      <h3 className={classes['boxTitle']}>{title}</h3>
      <p className={classes['text']}>{text}</p>
      <Button
        onClick={() => {
          form.change(relaxDraft(shutOut));
        }}
      >
        {button}
      </Button>
    </div>
  );
}

function CostBox({ preview }: { preview: SignalPreview }) {
  const { lines, total } = listCosts(preview);
  return (
    <div className={classes['box']}>
      <FactList>
        {lines.map(({ name, value }) => (
          <FactRow key={name} name={name}>
            {value}
          </FactRow>
        ))}
        <FactRow name="A month like the last one" isTotal>
          {total}
        </FactRow>
      </FactList>
    </div>
  );
}

function Counted({ form, preview }: { form: SignalForm; preview: SignalPreview }) {
  const { isCounting } = form.counting;
  const { text, title } = describeOften(preview, form.draft.kind);
  return (
    <>
      <div role="status" aria-busy={isCounting}>
        <h2 className={classes['title']}>{title}</h2>
        <p className={classes['text']}>{text}</p>
      </div>
      {preview.companyCount === 0 ? (
        <ShutOutCard form={form} preview={preview} />
      ) : (
        <>
          <Examples companies={preview.companies} />
          <CostBox preview={preview} />
        </>
      )}
    </>
  );
}

function Uncounted({ form: { counting, draft } }: { form: SignalForm }) {
  if (counting.isCounting) {
    return (
      <div role="status" aria-label="Counting companies" className={classes['examples']}>
        <Skeleton width="60%" height="1.5rem" />
        <Skeleton width="100%" height="1rem" />
        <Skeleton width="100%" height="1rem" />
      </div>
    );
  }
  return (
    <div>
      <h2 className={classes['title']}>How often would it come in?</h2>
      <p className={classes['text']}>
        {draft.kind === 'technology_changed'
          ? 'Choose a list and a tool to see it for the last 30 days.'
          : 'Choose a website and a list to see it for the last 30 days.'}
      </p>
    </div>
  );
}

export function PreviewPanel({ form }: { form: SignalForm }) {
  const { error, preview, retry } = form.counting;
  return (
    <section aria-label="The last 30 days" className={classes['preview']}>
      {error !== undefined && (
        <div className={classes['failed']}>
          <p role="alert" className={classes['failedWords']}>
            {error}
          </p>
          <Button onClick={retry}>Try again</Button>
        </div>
      )}
      {preview === undefined
        ? error === undefined && <Uncounted form={form} />
        : error === undefined && <Counted form={form} preview={preview} />}
    </section>
  );
}
