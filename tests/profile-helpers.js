// Shared in-memory storage and Web Locks stand-ins for profile tests.
export function createStore(initial = {}) {
  const map = new Map(Object.entries(initial));
  const hooks = { beforeSet: null, beforeGet: null, beforeRemove: null };
  return {
    map,
    hooks,
    get length() {
      return map.size;
    },
    key(index) {
      return [...map.keys()][index] ?? null;
    },
    getItem(key) {
      hooks.beforeGet?.(key);
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      hooks.beforeSet?.(key, String(value));
      map.set(key, String(value));
    },
    removeItem(key) {
      hooks.beforeRemove?.(key);
      map.delete(key);
    },
  };
}

export function createSessionStore(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
}

export function createLocks() {
  const held = new Map();
  const queues = new Map();
  const start = (name, options, callback, resolve, reject) => {
    held.set(name, (held.get(name) || 0) + 1);
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      const count = (held.get(name) || 0) - 1;
      if (count <= 0) held.delete(name);
      else held.set(name, count);
      const queue = queues.get(name);
      if (queue?.length) {
        const next = queue.shift();
        if (!queue.length) queues.delete(name);
        next();
      }
    };
    let result;
    try {
      result = callback ? callback({ name, mode: options.mode || 'exclusive' }) : undefined;
    } catch (error) {
      release();
      reject(error);
      return;
    }
    Promise.resolve(result).then(
      (value) => {
        release();
        resolve(value);
      },
      (error) => {
        release();
        reject(error);
      },
    );
  };
  const request = (name, options = {}, callback) => {
    if (typeof options === 'function') {
      callback = options;
      options = {};
    }
    return new Promise((resolve, reject) => {
      if (held.has(name)) {
        if (options.ifAvailable) {
          Promise.resolve()
            .then(() => (callback ? callback(null) : undefined))
            .then(resolve, reject);
          return;
        }
        if (!queues.has(name)) queues.set(name, []);
        queues.get(name).push(() => start(name, options, callback, resolve, reject));
        return;
      }
      start(name, options, callback, resolve, reject);
    });
  };
  const query = async () => ({
    held: [...held.keys()].map((name) => ({ name, mode: 'exclusive' })),
    pending: [],
  });
  return {
    request,
    query,
    isHeld: (name) => held.has(name),
    forceLose: (name) => {
      held.delete(name);
    },
  };
}

export function sequenceIds(prefix = '00000000-0000-4000-8000-') {
  let n = 0;
  return () => {
    n++;
    const suffix = n.toString(16).padStart(12, '0');
    return prefix + suffix;
  };
}

export const fixedNow =
  (iso = '2026-12-19T08:00:00.000Z') =>
  () =>
    new Date(iso);
