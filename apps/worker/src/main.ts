import { areas } from '@swift-wing/workflows';
import { Runtime } from '@temporalio/worker';
import { readSettings } from './environment.ts';
import { runWorker } from './run-worker.ts';

const settings = readSettings(process.env);
const { logger } = Runtime.instance();

await runWorker({
  areas,
  environment: process.env,
  log: (level, message, details) => {
    logger[level](message, details);
  },
  settings,
});
