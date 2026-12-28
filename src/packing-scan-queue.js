export function createPackingScanQueue() {
  let pending = 0;
  let generation = 0;
  let tail = Promise.resolve();
  return {
    pending: () => pending,
    enqueue(scan, discarded) {
      const batch = generation;
      pending++;
      const next = tail.then(async () => {
        if (batch !== generation) { discarded(); return false; }
        try {
          const accepted = await scan();
          if (!accepted) generation++;
          return accepted;
        } catch {
          generation++;
          discarded();
          return false;
        }
      }).finally(() => { pending--; });
      tail = next;
      return next;
    }
  };
}
