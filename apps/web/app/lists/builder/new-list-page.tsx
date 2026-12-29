import type { ListBuilder } from '@swift-wing/shared';
import { Button, CrumbLink, Icon, Page, PageBar } from '@swift-wing/ui';
import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { CompanyCreate, CompanyPhoneCreate } from '../companies/company-create.tsx';
import type { CompanyCreateProps } from '../companies/company-create.tsx';
import { CompanyFields } from '../companies/company-fields.tsx';
import { CompanyPane } from '../companies/company-pane.tsx';
import { StoreStart } from '../companies/store-start.tsx';
import { useCompanyBuilder } from '../companies/use-company-builder.ts';
import type { CompanyBuilder } from '../companies/use-company-builder.ts';
import { useNewCompanies } from '../companies/use-new-companies.ts';
import { readSource, storeStart } from '../read-source.ts';
import type { LeadSource } from '../read-source.ts';
import { CreatePart } from './create-part.tsx';
import type { CreatePartProps } from './create-part.tsx';
import { findRule } from './edit-rules.ts';
import { EmptyListDialog } from './empty-list-dialog.tsx';
import { MatchPane } from './match-pane.tsx';
import classes from './new-list-page.module.css';
import { PhoneCreate } from './phone-create.tsx';
import { PhoneRules } from './phone-rules.tsx';
import { RulePage } from './rule-page.tsx';
import { RulesEditor } from './rules-editor.tsx';
import { ChoicePart, SourceLine } from './source-parts.tsx';
import { useBuilderFocus, useInvalidFocus, useStartFocus } from './use-builder-focus.ts';
import { useBuilder } from './use-builder.ts';
import type { Builder } from './use-builder.ts';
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

type BuilderBarProps = Pick<ListBuilder, 'into'> & { onEmpty: () => void; title: string };

function BuilderBar({ into, onEmpty, title }: BuilderBarProps) {
  return into === null ? (
    <PageBar
      title={title}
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
      title={title}
      parent={<ListCrumbs {...into} />}
      actions={
        <Button variant="quiet" component={Link} to={`/lists/${into.id}`}>
          Discard
        </Button>
      }
    />
  );
}

function PeoplePanes({ builder, onOpen, request, start }: PeoplePanesProps) {
  return (
    <>
      <div className={classes['query']}>
        <SourceLine
          facts={builder.builder}
          source={builder.source}
          onChoose={builder.chooseSource}
        />
        {start}
        <RulesEditor builder={builder} />
        <PhoneRules builder={builder} onOpen={onOpen} />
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
    </>
  );
}

type PeoplePanesProps = CreatePartProps & {
  onOpen: (ruleId: string) => void;
  start: ReactNode;
};

function CompanyPanes({ builder, onChoose, request, start }: CompanyPanesProps) {
  return (
    <>
      <div className={classes['query']}>
        <SourceLine facts={builder.facts} source="companies" onChoose={onChoose} />
        {start}
        <CompanyFields builder={builder} />
      </div>
      <div className={classes['outcome']}>
        <div className={classes['match']}>
          <CompanyPane builder={builder} />
        </div>
        <div className={classes['create']}>
          <CompanyCreate builder={builder} request={request} />
        </div>
      </div>
    </>
  );
}

type CompanyPanesProps = CompanyCreateProps & {
  onChoose: (source: LeadSource) => void;
  start: ReactNode;
};

function nameTitle({ into }: ListBuilder, isCompanies: boolean) {
  if (into === null) {
    return 'New list';
  }
  return isCompanies ? 'Find companies' : 'Find people';
}

type Builders = { builder: Builder; companies: CompanyBuilder };

function canStart(isCompanies: boolean, { builder, companies }: Builders) {
  if (companies.isOff) {
    return false;
  }
  return isCompanies
    ? companies.query === null
    : builder.source === 'people' && builder.matchState.phase === 'idle';
}

export function NewListPage({ facts }: { facts: ListBuilder }) {
  const [parameters] = useSearchParams();
  const builder = useBuilder(facts);
  const request = useNewList(builder);
  const companies = useCompanyBuilder(facts);
  const companyRequest = useNewCompanies(companies);
  const [isEmptyOpen, setIsEmptyOpen] = useState(false);
  const { close, open, ruleId } = useOpenRule();
  const page = useRef<HTMLDivElement>(null);
  const isCompanies = readSource(parameters, facts.into !== null) === 'companies';
  const openRule = isCompanies ? undefined : findRule(builder.rules, ruleId);
  const { attempt, state } = builder;
  useBuilderFocus(page, { attempt, focus: state.focus, onOpen: open });
  useInvalidFocus(page, companies.attempt);
  useStartFocus(page, companies.startCount);

  function startEmpty() {
    setIsEmptyOpen(true);
  }

  function startStores() {
    companies.start(storeStart);
    builder.chooseSource('companies');
  }

  const start = canStart(isCompanies, { builder, companies }) && (
    <StoreStart onStart={startStores} />
  );

  return (
    <Page isFilled>
      <BuilderBar into={facts.into} title={nameTitle(facts, isCompanies)} onEmpty={startEmpty} />
      <div ref={page} className={classes['panes']}>
        {isCompanies ? (
          <CompanyPanes
            builder={companies}
            request={companyRequest}
            start={start}
            onChoose={builder.chooseSource}
          />
        ) : (
          <PeoplePanes builder={builder} request={request} start={start} onOpen={open} />
        )}
        {facts.into === null && (
          <div className={classes['phoneEmpty']}>
            <Button variant="quiet" isWide onClick={startEmpty}>
              Start with an empty list
            </Button>
          </div>
        )}
      </div>
      {isCompanies ? (
        <CompanyPhoneCreate builder={companies} request={companyRequest} />
      ) : (
        <PhoneCreate builder={builder} request={request} />
      )}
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
