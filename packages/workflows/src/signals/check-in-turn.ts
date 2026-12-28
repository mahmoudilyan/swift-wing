export type FindHost = (domain: string) => Promise<string>;

type Turns<Result> = {
  check: (domain: string) => Promise<Result>;
  findHost: FindHost;
  isOver: () => boolean;
  atOnce: number;
};

export async function checkInTurn<Result>(
  domains: readonly string[],
  { atOnce, check, findHost, isOver }: Turns<Result>,
): Promise<{ domain: string; result: Result }[]> {
  const lastAtHost = new Map<string, Promise<void>>();
  const waiting = [...domains];
  const done: { domain: string; result: Result }[] = [];

  async function takeTurn(domain: string) {
    const host = await findHost(domain);
    const before = lastAtHost.get(host) ?? Promise.resolve();
    const own = before.then(async () => {
      if (!isOver()) {
        done.push({ domain, result: await check(domain) });
      }
    });
    lastAtHost.set(
      host,
      own.catch(() => undefined),
    );
    await own;
  }

  async function work() {
    for (let domain = waiting.shift(); domain !== undefined; domain = waiting.shift()) {
      if (isOver()) {
        return;
      }
      await takeTurn(domain);
    }
  }

  await Promise.all(Array.from({ length: atOnce }, work));
  return done;
}
