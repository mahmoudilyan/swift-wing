import { readCountry, readDomain } from '@swift-wing/shared';
import type { LeadField, Rule, RuleField, RuleGroup, RuleOperator } from '@swift-wing/shared';
import { and, eq, exists, isNotNull, isNull, not, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Database } from '../create-database.ts';
import { leads } from '../schema/index.ts';
import { isOneOf } from './id-lists.ts';

type Reader = Pick<Database, 'select'>;
type TextField = Exclude<LeadField, 'agreed_to_ads_on' | 'company_size'>;

const textColumns = {
  name: leads.name,
  company: leads.company,
  job_title: leads.jobTitle,
  company_domain: leads.companyDomain,
  country: leads.country,
  industry: leads.industry,
  linkedin_url: leads.linkedinUrl,
  work_email: leads.workEmail,
  phone: leads.phone,
  ads_agreement: leads.adsAgreement,
} satisfies Record<TextField, unknown>;

const valueReaders: Partial<Record<RuleField, (value: string) => string>> = {
  company_domain: (value) => readDomain(value) ?? value,
  country: readCountry,
};

function isTextField(field: RuleField): field is TextField {
  return Object.hasOwn(textColumns, field);
}

function isAnyOf(field: TextField, values: readonly string[]) {
  const texts = values.map(valueReaders[field] ?? ((value) => value));
  return sql`lower(${textColumns[field]}) = any(
    array(select lower(wanted) from unnest(${sql.param(texts)}::text[]) as wanted)
  )`;
}

function escapePattern(value: string) {
  return `%${value.replaceAll(/[%_\\]/g, String.raw`\$&`)}%`;
}

function containsAny(field: TextField, values: readonly string[]) {
  return sql`${textColumns[field]} ilike any(${sql.param(values.map(escapePattern))}::text[])`;
}

function unlessTrue(condition: SQL) {
  return sql`(${condition}) is not true`;
}

function matchesText(field: TextField, { operator, values }: Rule): SQL | undefined {
  switch (operator) {
    case 'any_of':
      return isAnyOf(field, values);
    case 'none_of':
      return unlessTrue(isAnyOf(field, values));
    case 'contains':
      return containsAny(field, values);
    case 'not_contains':
      return unlessTrue(containsAny(field, values));
    case 'is_empty':
      return isNull(textColumns[field]);
    case 'is_not_empty':
      return isNotNull(textColumns[field]);
    default:
      return undefined;
  }
}

function matchesSize({ operator, from = 0, to = 0 }: Rule): SQL | undefined {
  const size = leads.companySize;
  const conditions: Partial<Record<RuleOperator, SQL>> = {
    between: sql`${size} between ${from} and ${to}`,
    over: sql`${size} > ${from}`,
    under: sql`${size} < ${to}`,
    is_empty: isNull(size),
    is_not_empty: isNotNull(size),
  };
  return conditions[operator];
}

function matchesAgreementDate({ operator }: Rule): SQL | undefined {
  const day = leads.agreedToAdsOn;
  const conditions: Partial<Record<RuleOperator, SQL>> = {
    is_empty: isNull(day),
    is_not_empty: isNotNull(day),
  };
  return conditions[operator];
}

function hasEmailState(values: readonly string[]) {
  const states = [
    ...(values.includes('verified') ? [eq(leads.isEmailVerified, true)] : []),
    ...(values.includes('not_verified')
      ? [sql`(${leads.workEmail} is not null and not ${leads.isEmailVerified})`]
      : []),
  ];
  return or(...states) ?? sql`false`;
}

function matchesEmail(rule: Rule): SQL | undefined {
  if (rule.operator === 'is') {
    return hasEmailState(rule.values);
  }
  return rule.operator === 'is_not'
    ? not(hasEmailState(rule.values))
    : matchesText('work_email', rule);
}

function isInList(database: Reader, { operator, values }: Rule): SQL | undefined {
  const other = alias(leads, 'other');
  const theirLeads = database
    .select({ rowId: other.rowId })
    .from(other)
    .where(
      and(
        eq(other.workspaceId, leads.workspaceId),
        eq(other.personId, leads.personId),
        isOneOf(other.sheetId, values),
      ),
    );
  if (operator !== 'is' && operator !== 'is_not') {
    return undefined;
  }
  return operator === 'is' ? exists(theirLeads) : not(exists(theirLeads));
}

function findCondition(database: Reader, rule: Rule): SQL | undefined {
  switch (rule.field) {
    case 'company_size':
      return matchesSize(rule);
    case 'agreed_to_ads_on':
      return matchesAgreementDate(rule);
    case 'work_email':
      return matchesEmail(rule);
    case 'list':
      return isInList(database, rule);
    default:
      return isTextField(rule.field) ? matchesText(rule.field, rule) : undefined;
  }
}

function matchesRule(database: Reader, rule: Rule): SQL {
  const condition = findCondition(database, rule);
  if (condition === undefined) {
    throw new Error(`A rule cannot be used with leads: ${rule.field} ${rule.operator}`);
  }
  return condition;
}

export function matchesRules(database: Reader, group: RuleGroup): SQL {
  const conditions = group.rules.map((item) =>
    item.kind === 'rule' ? matchesRule(database, item) : matchesRules(database, item),
  );
  const joined = group.match === 'all' ? and(...conditions) : or(...conditions);
  return sql`(${joined ?? sql`false`})`;
}
