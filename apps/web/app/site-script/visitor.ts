const storageKey = 'swiftwing_visitor';
const longestPauseMs = 90 * 24 * 60 * 60_000;
const idLength = 36;

export function createId() {
  return '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (text) => {
    const digit = Number(text);
    const [byte = 0] = crypto.getRandomValues(new Uint8Array(1));
    return (digit ^ (byte & (15 >> (digit / 4)))).toString(16);
  });
}

function store(change: (storage: Storage) => void) {
  try {
    change(localStorage);
  } catch {
    return;
  }
}

export function createVisitor() {
  let known = '';
  return {
    read() {
      store((storage) => {
        const [id = '', seenAt] = (storage.getItem(storageKey) ?? '').split(' ');
        if (id.length === idLength && Date.now() - Number(seenAt) < longestPauseMs) {
          known = id;
        }
      });
      known ||= createId();
      store((storage) => {
        storage.setItem(storageKey, `${known} ${Date.now()}`);
      });
      return known;
    },
    forget() {
      known = '';
      store((storage) => {
        storage.removeItem(storageKey);
      });
    },
  };
}
