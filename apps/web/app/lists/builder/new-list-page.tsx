import type { ListBuilder } from '@swift-wing/shared';
import { Button, CrumbLink, Icon, Page, PageBar } from '@swift-wing/ui';
import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { CreatePart } from './create-part.tsx';
import { findRule } from './edit-rules.ts';
import { EmptyListDialog } from './empty-list-dialog.tsx';
import { MatchPane } from './match-pane.tsx';
import classes from './new-list-page.module.css';
import { PhoneCreate } from './phone-create.tsx';
import { PhoneRules } from './phone-rules.tsx';
import { RulePage } from './rule-page.tsx';
import { RulesEditor } from './rules-editor.tsx';
import { ChoicePart, SourceLine } from './source-parts.tsx';
import { useBuilderFocus } from './use-builder-focus.ts';
import { useBuilder } from './use-builder.ts';
import { useNewList } from './use-new-list.ts';
import { useOpenRule } from './use-open-rule.ts';

type Destination = NonNullable<ListBuilder['into']>;

function ListCrumbs({ id, name }: Destination) {
  return (
    <>
      <span className={classes['wideCrumb']}>
        <CrumbLink component={Link} to="/lists">
          Lists
        </CrumbLink>
        <Icon name="chevron-right" />
      </span>
      <CrumbLink component={Link} to={`/lists/${id}`}>
        {name}
      </CrumbLink>
    </>
  );
}

function BuilderBar({ into, onEmpty }: Pick<ListBuilder, 'into'> & { onEmpty: () => void }) {
  return into === null ? (
    <PageBar
      title="New list"
      parent={
        <CrumbLink component={Link} to="/lists">
          Lists
        </CrumbLink>
      }
      actions={
        <>
          <Button variant="quiet" onClick={onEmpty}>
            Start with an empty list
          </Button>
          <Button variant="quiet" component={Link} to="/lists">
            Discard
          </Button>
        </>
      }
    />
  ) : (
    <PageBar
      title="Find people"
      parent={<ListCrumbs {...into} />}
      actions={
        <Button variant="quiet" component={Link} to={`/lists/${into.id}`}>
          Discard
        </Button>
      }
    />
  );
}

export function NewListPage({ facts }: { facts: ListBuilder }) {
  const builder = useBuilder(facts);
  const request = useNewList(builder);
  const [isEmptyOpen, setIsEmptyOpen] = useState(false);
  const { close, open, ruleId } = useOpenRule();
  const page = useRef<HTMLDivElement>(null);
  const openRule = findRule(builder.rules, ruleId);
  const { attempt, state } = builder;
  useBuilderFocus(page, { attempt, focus: state.focus, onOpen: open });

  function startEmpty() {
    setIsEmptyOpen(true);
  }

  return (
    <Page isFilled>
      <BuilderBar into={facts.into} onEmpty={startEmpty} />
      <div ref={page} className={classes['panes']}>
        <div className={classes['query']}>
          <SourceLine builder={builder} />
          <RulesEditor builder={builder} />
          <PhoneRules builder={builder} onOpen={open} />
          <ChoicePart builder={builder} />
        </div>
        <div className={classes['outcome']}>
          <div className={classes['match']}>
            <MatchPane builder={builder} />
          </div>
          <div className={classes['create']}>
            <CreatePart builder={builder} request={request} />
          </div>
        </div>
        {facts.into === null && (
          <div className={classes['phoneEmpty']}>
            <Button variant="quiet" isWide onClick={startEmpty}>
              Start with an empty list
            </Button>
          </div>
        )}
      </div>
      <PhoneCreate builder={builder} request={request} />
      {openRule !== undefined && (
        <RulePage key={openRule.id} builder={builder} rule={openRule} onClose={close} />
      )}
      {isEmptyOpen && (
        <EmptyListDialog
          onClose={() => {
            setIsEmptyOpen(false);
          }}
        />
      )}
    </Page>
  );
}
