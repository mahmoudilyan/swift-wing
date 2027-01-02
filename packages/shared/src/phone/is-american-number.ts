import metadata from 'libphonenumber-js/min/metadata';
import { z } from 'zod';

const nationalLength = 10;
const typesPlace = 11;
const typeSchema = z.tuple([z.string()]).rest(z.unknown());
const american = /^1[2-9]\d{9}$/;

function readPattern(type: unknown) {
  const { data } = typeSchema.safeParse(type);
  const [pattern = '', lengths] = data ?? [];
  const isOther = Array.isArray(lengths) && !lengths.includes(nationalLength);
  return pattern === '' || isOther ? [] : [pattern];
}

function readAmericanPatterns() {
  const { data: plan = [] } = z.array(z.unknown()).safeParse(metadata.countries.US);
  const { data: types = [] } = z.array(z.unknown()).safeParse(plan[typesPlace]);
  return types.flatMap(readPattern);
}

const patterns = readAmericanPatterns();
const known = patterns.length === 0 ? undefined : new RegExp(`^1(?:${patterns.join('|')})$`);

export function isAmericanNumber(digits: string) {
  return american.test(digits) && known?.test(digits) === true;
}
