export async function takeTurns<Item>(
  items: readonly Item[],
  {
    atOnce,
    endsAt,
    giveBack,
    work,
  }: {
    atOnce: number;
    endsAt: number;
    giveBack: (item: Item) => Promise<void>;
    work: (item: Item) => Promise<'done' | 'source_failed'>;
  },
): Promise<boolean> {
  const waiting = [...items];
  let mayGoOn = true;
  const takeTurn = async () => {
    for (let item = waiting.shift(); item !== undefined; item = waiting.shift()) {
      if (Date.now() >= endsAt) {
        await giveBack(item);
      } else if ((await work(item)) === 'source_failed') {
        mayGoOn = false;
      }
    }
  };
  await Promise.all(Array.from({ length: atOnce }, takeTurn));
  return mayGoOn;
}
