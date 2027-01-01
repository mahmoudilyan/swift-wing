import { z } from 'zod';

export const longestSearch = 200;
export const longestCellValue = 5000;
export const maximumFilters = 10;
export const maximumSelectedLeads = 50_000;

export const leadFilterOperators = [
  'contains',
  'equals',
  'more_than',
  'less_than',
  'is_empty',
  'is_not_empty',
  'status_is',
] as const;
export type LeadFilterOperator = (typeof leadFilterOperators)[number];

export const leadFilterStatuses = ['found', 'no_match', 'failed', 'not_run', 'typed'] as const;
export type LeadFilterStatus = (typeof leadFilterStatuses)[number];

const columnKey = z.number().int().min(1).max(2_147_483_647);
const operatorsWithoutValue: readonly LeadFilterOperator[] = ['is_empty', 'is_not_empty'];
const numberOperators: readonly LeadFilterOperator[] = ['more_than', 'less_than'];
const withoutNullCharacters = (value: string) => value.replaceAll('\0', '');

export function readFilterNumber(value: string) {
  const number = value.replaceAll(/[,\s]/g, '');
  return /^\d{1,15}(?:\.\d{1,6})?$/.test(number) ? number : undefined;
}

export const leadFilterSchema = z
  .object({
    key: columnKey,
    operator: z.enum(leadFilterOperators),
    value: z.string().max(longestCellValue).transform(withoutNullCharacters),
  })
  .refine(
    ({ operator, value }) =>
      operator !== 'status_is' || leadFilterStatuses.some((status) => status === value),
  )
  .refine(
    ({ operator, value }) =>
      !numberOperators.includes(operator) || value === '' || readFilterNumber(value) !== undefined,
  );

export const leadSortSchema = z.object({ key: columnKey, direction: z.enum(['asc', 'desc']) });

export const leadViewSchema = z.object({
  search: z.string().trim().max(longestSearch).transform(withoutNullCharacters),
  filters: z.array(leadFilterSchema).max(maximumFilters),
  sort: leadSortSchema.nullable(),
});

const rowIds = z.array(z.uuid()).max(maximumSelectedLeads);

export const leadSelectionSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.enum(['all', 'failed']) }),
  z.object({ kind: z.literal('rows'), rowIds }),
  z.object({ kind: z.literal('view'), view: leadViewSchema, exceptRowIds: rowIds }),
]);

export type LeadFilter = z.output<typeof leadFilterSchema>;
export type LeadView = z.output<typeof leadViewSchema>;
export type LeadSelection = z.output<typeof leadSelectionSchema>;

export const emptyLeadView: LeadView = { search: '', filters: [], sort: null };

export function isEmptyLeadView({ search, filters, sort }: LeadView) {
  return search === '' && filters.length === 0 && sort === null;
}

function readParts(text: string): [string, string, string] {
  const [key = '', middle = '', ...rest] = text.split('.');
  return [key, middle, rest.join('.')];
}

export function writeLeadView({ search, filters, sort }: LeadView) {
  const parameters: [string, string][] = [];
  if (search !== '') {
    parameters.push(['q', search]);
  }
  if (sort !== null) {
    parameters.push(['sort', `${sort.key}.${sort.direction}`]);
  }
  for (const { key, operator, value } of filters) {
    const rule = `${key}.${operator}`;
    parameters.push([
      'filter',
      operatorsWithoutValue.includes(operator) ? rule : `${rule}.${value}`,
    ]);
  }
  return parameters;
}

export function readLeadView(parameters: URLSearchParams) {
  const sort = parameters.get('sort');
  const [sortKey, direction] = readParts(sort ?? '');
  return leadViewSchema.safeParse({
    search: parameters.get('q') ?? '',
    sort: sort === null || sort === '' ? null : { key: Number(sortKey), direction },
    filters: parameters.getAll('filter').map((filter) => {
      const [key, operator, value] = readParts(filter);
      return { key: Number(key), operator, value };
    }),
  });
}
