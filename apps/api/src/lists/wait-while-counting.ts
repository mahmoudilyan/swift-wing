import { setTimeout } from 'node:timers/promises';

export async function waitWhileCounting<Preview extends { status: string }>(
  read: () => Promise<Preview | undefined>,
  longestWaitMs: number,
) {
  const endsAt = performance.now() + longestWaitMs;
  let preview = await read();
  while (preview?.status === 'counting' && performance.now() < endsAt) {
    await setTimeout(250);
    preview = await read();
  }
  return preview;
}
