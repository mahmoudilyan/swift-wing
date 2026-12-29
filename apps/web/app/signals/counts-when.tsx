import {
  findTechnologyName,
  maximumWatchedTechnologies,
  technologies,
  technologyCategoryLabels,
} from '@swift-wing/shared';
import { AmountField, Chip, SelectField, StatusBadge, TextField } from '@swift-wing/ui';
import { useId } from 'react';
import { FieldError, FormNote, FormPart, Statement } from '../ads/form-part.tsx';
import { TextLink } from '../components/text-action.tsx';
import { describeConnect } from '../connect/connect-names.ts';
import { describeAge } from '../describe-time.ts';
import type { Moments } from '../describe-time.ts';
import { integrationsAddress } from '../integrations/describe-integrations.ts';
import { describeWatchedList } from './describe-signals.ts';
import { FundingFields } from './funding-fields.tsx';
import { JobFields } from './job-fields.tsx';
import { RuleField } from './rule-field.tsx';
import type { SignalDraft, WatchedChange } from './signal-draft.ts';
import classes from './signal-form.module.css';
import { scriptAddress } from './signals-bar.tsx';
import type { SignalForm } from './use-signal-form.ts';

type FieldsProps = { form: SignalForm; moments: Moments };

function SiteState({ form, moments }: FieldsProps) {
  const { sites } = form.options;
  const site = sites.find(({ id }) => id === form.draft.siteId);
  if (site === undefined && sites.length > 0) {
    return null;
  }
  const lastVisitAt = site?.lastVisitAt ?? null;
  return lastVisitAt === null ? (
    <span className={classes['pair']}>
      <StatusBadge status="queued">Waits for the website script</StatusBadge>
      <TextLink to={scriptAddress}>Set it up</TextLink>
    </span>
  ) : (
    <StatusBadge status="done">{`Last visit ${describeLastVisit(lastVisitAt, moments)}`}</StatusBadge>
  );
}

function describeLastVisit(at: string, moments: Moments) {
  const words = describeAge(at, moments);
  return words === 'Just now' ? 'just now' : words;
}

function SiteField({ form, moments }: FieldsProps) {
  const { change, draft, errors, options } = form;
  return (
    <RuleField joiner="Where" name="Website is" hasProblem={errors.siteId !== undefined}>
      <SelectField
        label="Website"
        isLabelHidden
        look="form"
        placeholder="Choose a website"
        options={options.sites.map(({ domain, id }) => ({ value: id, label: domain }))}
        value={draft.siteId}
        error={errors.siteId}
        onChange={(siteId) => {
          change({ siteId });
        }}
      />
      <SiteState form={form} moments={moments} />
    </RuleField>
  );
}

function PathField({ form: { change, draft, errors } }: { form: SignalForm }) {
  return (
    <RuleField joiner="and" name="Address contains" hasProblem={errors.pathContains !== undefined}>
      <TextField
        label="Page address contains"
        isLabelHidden
        autoComplete="off"
        placeholder="Any page"
        dir="auto"
        value={draft.pathContains}
        error={errors.pathContains}
        note="Such as /pricing. Leave it empty for any page."
        onChange={({ currentTarget: { value } }) => {
          change({ pathContains: value });
        }}
      />
    </RuleField>
  );
}

function TimesField({ form: { change, draft, errors } }: { form: SignalForm }) {
  return (
    <RuleField
      joiner="and"
      name="Visits at least"
      hasProblem={errors.times !== undefined || errors.withinDays !== undefined}
    >
      <div className={classes['pair']}>
        <AmountField
          label="Visits at least"
          isLabelHidden
          unit={draft.times === 1 ? 'visit' : 'visits'}
          value={draft.times}
          error={errors.times}
          onChange={(times) => {
            change({ times });
          }}
        />
        <span className={classes['word']}>in</span>
        <AmountField
          label="Within"
          isLabelHidden
          unit={draft.withinDays === 1 ? 'day' : 'days'}
          value={draft.withinDays}
          error={errors.withinDays}
          onChange={(withinDays) => {
            change({ withinDays });
          }}
        />
      </div>
      <FormNote>All visitors from one company count together.</FormNote>
    </RuleField>
  );
}

function ReadFormsField({ form }: { form: SignalForm }) {
  const noteId = useId();
  const { formSites, hasFormsError, needsForms, readsForms, setReadsForms } = form;
  if (!needsForms) {
    return null;
  }
  return (
    <FormPart title="Permission">
      <div data-problem={hasFormsError || undefined}>
        {formSites.isAdmin ? (
          <>
            <Statement
              label="Read the work email from sent forms"
              checked={readsForms}
              describedBy={noteId}
              error={hasFormsError ? 'Turn this on to hear about sent forms.' : undefined}
              onChange={setReadsForms}
            />
            <FormNote id={noteId}>
              This is off for this website. Swiftwing then keeps the work email a visitor types in a
              form, which is personal data, so your privacy page should say so.
            </FormNote>
          </>
        ) : (
          <>
            <FormNote>
              Reading sent forms is off for this website. Only an admin can turn it on, in the
              settings of the website script.
            </FormNote>
            <FieldError
              id={noteId}
              error={hasFormsError ? 'Ask an admin to turn on reading sent forms.' : undefined}
            />
          </>
        )}
      </div>
    </FormPart>
  );
}

function WatchedListField({ form: { change, draft, errors, options } }: { form: SignalForm }) {
  const list = options.lists.find(({ id }) => id === draft.listId);
  return (
    <RuleField joiner="Where" name="Company is in" hasProblem={errors.listId !== undefined}>
      <SelectField
        label="List to watch"
        isLabelHidden
        look="form"
        isSearchable
        placeholder="Choose a list"
        options={options.lists.map(({ id, name }) => ({ value: id, label: name }))}
        value={draft.listId}
        error={errors.listId}
        note={list === undefined ? undefined : describeWatchedList(draft.kind, list)}
        onChange={(listId) => {
          change({ listId });
        }}
      />
    </RuleField>
  );
}

const toolOptions = technologies.map(({ arabicName, category, name, slug }) => ({
  value: slug,
  label: `${name}${arabicName === null ? '' : ` ${arabicName}`}, ${technologyCategoryLabels[category].toLowerCase()}`,
}));

function ToolsField({ form: { change, draft, errors } }: { form: SignalForm }) {
  const { technologies: chosen } = draft;
  return (
    <RuleField joiner="and" name="Tool is any of" hasProblem={errors.technologies !== undefined}>
      {chosen.length > 0 && (
        <div className={classes['chips']}>
          {chosen.map((slug) => (
            <Chip
              key={slug}
              onRemove={() => {
                change({ technologies: chosen.filter((other) => other !== slug) });
              }}
            >
              {findTechnologyName(slug)}
            </Chip>
          ))}
        </div>
      )}
      <SelectField
        key={chosen.join(' ')}
        label="Add a tool"
        isLabelHidden
        look="form"
        isSearchable
        placeholder={chosen.length === 0 ? 'Choose a tool' : 'Add another tool'}
        options={toolOptions.filter(({ value }) => !chosen.includes(value))}
        value={null}
        disabled={chosen.length >= maximumWatchedTechnologies}
        error={errors.technologies}
        onChange={(slug) => {
          change({ technologies: [...chosen, slug] });
        }}
      />
    </RuleField>
  );
}

const changeOptions: readonly { value: WatchedChange; label: string }[] = [
  { value: 'started', label: 'Started using it' },
  { value: 'stopped', label: 'Stopped using it' },
  { value: 'any', label: 'Started or stopped' },
];

function ChangeField({ form: { change, draft } }: { form: SignalForm }) {
  return (
    <RuleField joiner="and" name="Company has">
      <SelectField
        label="What changed"
        isLabelHidden
        look="form"
        options={changeOptions}
        value={draft.change}
        onChange={(value) => {
          change({
            change: changeOptions.find((option) => option.value === value)?.value ?? 'any',
          });
        }}
      />
      <FormNote>
        Swiftwing reads the home page of each company about once a week, and compares it with the
        last time.
      </FormNote>
    </RuleField>
  );
}

const meetingOptions: readonly { value: SignalDraft['meetingChange']; label: string }[] = [
  { value: 'booked', label: 'Booked' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'any', label: 'Booked or cancelled' },
];

function MeetingField({ form: { change, draft, options } }: { form: SignalForm }) {
  const isLost = options.kinds.some(
    ({ kind, needs }) => kind === 'meeting' && needs === 'calendly',
  );
  return (
    <RuleField joiner="Where" name="Meeting is">
      <SelectField
        label="What happened to the meeting"
        isLabelHidden
        look="form"
        options={meetingOptions}
        value={draft.meetingChange}
        onChange={(value) => {
          change({
            meetingChange: meetingOptions.find((option) => option.value === value)?.value ?? 'any',
          });
        }}
      />
      {isLost && (
        <span className={classes['pair']}>
          <StatusBadge status="failed">Calendly is not connected</StatusBadge>
          <TextLink to={integrationsAddress}>{describeConnect('calendly')}</TextLink>
        </span>
      )}
      <FormNote>A meeting that only moves to another time does not count again.</FormNote>
    </RuleField>
  );
}

function KindFields({ form, moments }: FieldsProps) {
  switch (form.draft.kind) {
    case 'page_viewed':
      return (
        <>
          <SiteField form={form} moments={moments} />
          <PathField form={form} />
          <TimesField form={form} />
        </>
      );
    case 'form_sent':
      return (
        <>
          <SiteField form={form} moments={moments} />
          <PathField form={form} />
        </>
      );
    case 'technology_changed':
      return (
        <>
          <WatchedListField form={form} />
          <ToolsField form={form} />
          <ChangeField form={form} />
        </>
      );
    case 'job_posted':
      return (
        <>
          <WatchedListField form={form} />
          <JobFields form={form} />
        </>
      );
    case 'funding_raised':
      return (
        <>
          <WatchedListField form={form} />
          <FundingFields form={form} />
        </>
      );
    case 'meeting':
      return <MeetingField form={form} />;
  }
}

export function CountsWhen(props: FieldsProps) {
  return (
    <>
      <FormPart title="It counts when">
        <div className={classes['rules']}>
          <KindFields {...props} />
        </div>
      </FormPart>
      <ReadFormsField form={props.form} />
    </>
  );
}
