import {
  companyContacts,
  companyPriceMicros,
  fewestProducts,
  formatCreditCount,
  formatCredits,
  listRuledOutTechnologies,
  maximumExcludedTechnologies,
  maximumSearchedCountries,
  maximumSearchedTechnologies,
  seenWithinChoices,
  sellingCompanyPriceMicros,
  technologies,
} from '@swift-wing/shared';
import { Button, ChoiceRow, SegmentedControl, SelectField, Text } from '@swift-wing/ui';
import { ChipField } from './chip-field.tsx';
import { countryChoices, technologyChoices } from './chip-choices.ts';
import { includesUnknownCountry, nameTechnologies, regions } from './company-form.ts';
import type { CompanyForm } from './company-form.ts';
import classes from './company-fields.module.css';
import { contactLabels, nameUnknownChoice } from './describe-companies.ts';
import type { CompanyBuilder } from './use-company-builder.ts';

type FieldsProps = { builder: CompanyBuilder };

const seenLabels: Record<(typeof seenWithinChoices)[number], string> = {
  30: 'In the last 30 days',
  90: 'In the last 90 days',
  180: 'In the last 6 months',
  365: 'In the last year',
};
const revealingPlatforms = nameTechnologies(
  technologies
    .filter(({ slug }) =>
      technologies.some(({ revealedByPlatforms }) => revealedByPlatforms.includes(slug)),
    )
    .map(({ slug }) => slug),
);

function UsesField({ builder: { change, form } }: FieldsProps) {
  return (
    <ChipField
      label="Their website uses"
      placeholder="Salla, Shopify, Tabby"
      choices={technologyChoices}
      maximum={maximumSearchedTechnologies}
      values={form.technologies}
      onChange={(chosen) => {
        change({ technologies: chosen });
      }}
    >
      {form.technologies.length > 1 && (
        <SegmentedControl
          label="How many of these tools"
          options={[
            { value: 'any', label: 'Any of these' },
            { value: 'all', label: 'All of these' },
          ]}
          value={form.match}
          onChange={(value) => {
            change({ match: value === 'all' ? 'all' : 'any' });
          }}
        />
      )}
    </ChipField>
  );
}

function RegionButtons({ builder: { change, form } }: FieldsProps) {
  return (
    <div className={classes['regions']} role="group" aria-label="Whole regions">
      {regions.map(({ codes, name }) => {
        const isWhole = codes.every((code) => form.countries.includes(code));
        return (
          <Button
            key={name}
            isActive={isWhole}
            aria-pressed={isWhole}
            onClick={() => {
              const others = form.countries.filter((code) => !codes.some((own) => own === code));
              const wanted = isWhole ? others : [...others, ...codes];
              change({ countries: wanted.slice(-maximumSearchedCountries) });
            }}
          >
            {name}
          </Button>
        );
      })}
    </div>
  );
}

function UnknownCountries({ builder: { change, form, match } }: FieldsProps) {
  return (
    <>
      <ChoiceRow
        label={nameUnknownChoice(match)}
        checked={includesUnknownCountry(form)}
        onChange={(includesUnknown) => {
          change({ includesUnknown });
        }}
      />
      <Text look="dense-note" tone="soft">
        Swiftwing reads their country from the website. One from elsewhere is left out at no cost,
        and one that does not say is added without a country.
      </Text>
    </>
  );
}

function CountriesField({ builder }: FieldsProps) {
  const { change, form } = builder;
  return (
    <ChipField
      label="Countries"
      placeholder="Any country"
      choices={countryChoices}
      maximum={maximumSearchedCountries}
      values={form.countries}
      onChange={(chosen) => {
        change({ countries: chosen });
      }}
    >
      <RegionButtons builder={builder} />
      {form.countries.length > 0 && <UnknownCountries builder={builder} />}
    </ChipField>
  );
}

function describeWithout(form: CompanyForm, hasChoices: boolean) {
  if (hasChoices) {
    return 'Known only once a website is checked. One that cannot be read is left out too, at no cost.';
  }
  return form.technologies.length === 0
    ? 'Choose what their website uses first.'
    : `Only ${revealingPlatforms} stores show for certain that a tool is missing. Choose ${revealingPlatforms} alone to use this.`;
}

function WithoutField({ builder: { change, form } }: FieldsProps) {
  const allowed = listRuledOutTechnologies(form);
  const note = describeWithout(form, allowed.length > 0);
  return allowed.length === 0 ? (
    <div className={classes['field']}>
      <span className={classes['label']}>Does not use</span>
      <Text look="dense-note" tone="soft">
        {note}
      </Text>
    </div>
  ) : (
    <ChipField
      label="Does not use"
      placeholder="Tabby, Tamara"
      note={note}
      choices={technologyChoices.filter(({ value }) => allowed.includes(value))}
      maximum={maximumExcludedTechnologies}
      values={form.without}
      onChange={(without) => {
        change({ without });
      }}
    />
  );
}

function NarrowFields({ builder: { change, form } }: FieldsProps) {
  return (
    <div className={classes['pair']}>
      <SelectField
        label="Contact"
        look="form"
        options={companyContacts.map((value) => ({ value, label: contactLabels[value] }))}
        value={form.contact}
        onChange={(value) => {
          const contact = companyContacts.find((known) => known === value);
          if (contact !== undefined) {
            change({ contact });
          }
        }}
      />
      <SelectField
        label="Website last seen"
        look="form"
        options={seenWithinChoices.map((days) => ({
          value: String(days),
          label: seenLabels[days],
        }))}
        value={String(form.seenWithinDays)}
        onChange={(value) => {
          const seenWithinDays = seenWithinChoices.find((days) => String(days) === value);
          if (seenWithinDays !== undefined) {
            change({ seenWithinDays });
          }
        }}
      />
    </div>
  );
}

function LeaveOut({ builder: { change, facts, form } }: FieldsProps) {
  return (
    <fieldset className={classes['choices']}>
      <legend className={classes['choicesTitle']}>Leave out</legend>
      <ChoiceRow
        label="Companies already in your lists"
        count={facts.companyCount}
        checked={form.leaveOutKnown}
        onChange={(leaveOutKnown) => {
          change({ leaveOutKnown });
        }}
      />
      <ChoiceRow
        label="Companies that asked not to be contacted"
        checked={form.leaveOutDoNotContact}
        onChange={(leaveOutDoNotContact) => {
          change({ leaveOutDoNotContact });
        }}
      />
      {form.technologies.includes('woocommerce') && (
        <>
          <ChoiceRow
            label={`WooCommerce websites with fewer than ${String(fewestProducts)} products for sale`}
            checked={form.needsProducts}
            onChange={(needsProducts) => {
              change({ needsProducts });
            }}
          />
          <Text look="dense-note" tone="soft">
            WooCommerce is also installed on websites that sell nothing. With this choice each
            company costs {formatCredits(sellingCompanyPriceMicros)} instead of{' '}
            {formatCreditCount(companyPriceMicros)}. A website that does not show its products is
            left out too, at no cost.
          </Text>
        </>
      )}
    </fieldset>
  );
}

export function CompanyFields({ builder }: FieldsProps) {
  return (
    <>
      <div className={classes['root']}>
        <div data-company-tools="">
          <UsesField builder={builder} />
        </div>
        <CountriesField builder={builder} />
        <NarrowFields builder={builder} />
        <WithoutField builder={builder} />
      </div>
      <LeaveOut builder={builder} />
    </>
  );
}
