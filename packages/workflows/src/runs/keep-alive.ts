import { heartbeat } from '@temporalio/activity';

const intervalMs = 5000;

export async function keepAlive<Result>(work: Promise<Result>): Promise<Result> {
  heartbeat();
  const timer = setInterval(() => {
    heartbeat();
  }, intervalMs);
  try {
    return await work;
  } finally {
    clearInterval(timer);
  }
}
