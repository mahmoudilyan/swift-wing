export type FakeAccount = {
  id: string;
  name: string;
  currency: string;
  state: 'open' | 'view_only' | 'closed' | 'test' | 'manager' | 'terms_not_accepted';
  managerId?: string;
};

export type FakeResult =
  | { status: 'waiting' | 'expired' | 'archived' | 'failed' | 'flagged' }
  | { status: 'ready'; matchedCount: number };

export type FakeAudience = {
  id: string;
  accountId: string;
  name: string;
  reference: string;
  people: readonly (readonly string[])[];
};

type StoredAudience = Omit<FakeAudience, 'people'> & {
  people: Map<string, readonly string[]>;
  peopleByIdentifier: Map<string, Set<string>>;
  isInUse: boolean;
  result: FakeResult | undefined;
};

export type FakeAudiences = ReturnType<typeof createFakeAudiences>;

export function createFakeAudiences({ firstId }: { firstId: number }) {
  const audiences = new Map<string, StoredAudience>();
  let nextId = firstId;
  let matchRate: number | undefined;

  function get(id: string) {
    const audience = audiences.get(id);
    if (!audience) throw new Error(`The fake has no audience ${id}`);
    return audience;
  }

  function removePerson(audience: StoredAudience, key: string) {
    for (const identifier of audience.people.get(key) ?? []) {
      audience.peopleByIdentifier.get(identifier)?.delete(key);
    }
    audience.people.delete(key);
  }

  return {
    create: (input: { accountId: string; name: string; reference: string }) => {
      const id = String(nextId);
      nextId += 1;
      audiences.set(id, {
        ...input,
        id,
        people: new Map(),
        peopleByIdentifier: new Map(),
        isInUse: false,
        result: undefined,
      });
      return id;
    },

    find: (id: string) => audiences.get(id),

    listStored: (accountId: string) =>
      [...audiences.values()].filter((audience) => audience.accountId === accountId),

    list: (): readonly FakeAudience[] =>
      [...audiences.values()].map(({ id, accountId, name, reference, people }) => ({
        id,
        accountId,
        name,
        reference,
        people: [...people.values()],
      })),

    rename: (id: string, name: string) => {
      get(id).name = name;
    },

    delete: (id: string) => {
      audiences.delete(id);
    },

    addPerson: (id: string, identifiers: readonly string[]) => {
      const audience = get(id);
      const key = JSON.stringify(identifiers);
      if (audience.result?.status === 'expired') audience.result = undefined;
      audience.people.set(key, identifiers);
      for (const identifier of identifiers) {
        const keys = audience.peopleByIdentifier.get(identifier) ?? new Set();
        audience.peopleByIdentifier.set(identifier, keys.add(key));
      }
    },

    removePerson: (id: string, identifiers: readonly string[]) => {
      const audience = get(id);
      const keys = identifiers.flatMap((identifier) => [
        ...(audience.peopleByIdentifier.get(identifier) ?? []),
      ]);
      for (const key of keys) removePerson(audience, key);
    },

    readResult: (id: string): FakeResult => {
      const { result, people } = get(id);
      if (result) return result;
      if (matchRate === undefined) return { status: 'waiting' };
      return { status: 'ready', matchedCount: Math.floor(people.size * matchRate) };
    },

    setResult: (id: string, result: FakeResult) => {
      const audience = get(id);
      audience.result = result;
      if (result.status !== 'expired') return;
      audience.people.clear();
      audience.peopleByIdentifier.clear();
    },

    setInUse: (id: string, isInUse: boolean) => {
      get(id).isInUse = isInUse;
    },

    setMatchRate: (rate: number | undefined) => {
      matchRate = rate;
    },
  };
}
