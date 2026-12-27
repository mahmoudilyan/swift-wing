import { createDatabase, setMonthlyAllowance } from '@swift-wing/database';
import { parseEnvironment } from '@swift-wing/shared';
import { environmentSchema } from './environment.ts';
import { allowanceUsage, readAllowanceChange } from './read-allowance-change.ts';

function readChange() {
  try {
    return readAllowanceChange(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    console.error(allowanceUsage);
    process.exit(1);
  }
}

const change = readChange();
const { DATABASE_URL } = parseEnvironment(
  environmentSchema.pick({ DATABASE_URL: true }),
  process.env,
);
const { database, close } = createDatabase(DATABASE_URL, console.error);

try {
  const changed = await setMonthlyAllowance(database, { ...change, at: new Date() });
  console.info(`Workspaces changed: ${changed.length}`);
  process.exitCode = changed.length === 0 ? 1 : 0;
} finally {
  await close();
}
