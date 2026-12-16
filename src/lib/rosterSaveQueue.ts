/**
 * Collapse a burst of roster edits into one save.
 * A second edit that arrives while the first save is in flight is sent once,
 * after that save, on top of the confirmed roster — not as a parallel rewrite.
 */
export function createRosterSaveQueue<T>(options: {
  save: (previous: T, next: T) => Promise<T>;
  onSaved: (saved: T, latest: boolean) => void;
  onFailed: (confirmed: T) => void;
}) {
  let confirmed: T | null = null;
  let latest: T | null = null;
  let dirty = false;
  let pumping = false;
  let gen = 0;
  const waiters: { gen: number; resolve: (ok: boolean) => void }[] = [];

  const resolveUpTo = (snapGen: number, ok: boolean) => {
    for (let index = waiters.length - 1; index >= 0; index -= 1) {
      const waiter = waiters[index];
      if (!waiter || waiter.gen > snapGen) continue;
      waiters.splice(index, 1);
      waiter.resolve(ok);
    }
  };

  const pump = async () => {
    if (pumping) return;
    pumping = true;
    try {
      while (dirty && confirmed !== null && latest !== null) {
        dirty = false;
        const snapGen = gen;
        const previous = confirmed;
        const next = latest;
        try {
          const saved = await options.save(previous, next);
          confirmed = saved;
          const stillLatest = !dirty;
          options.onSaved(saved, stillLatest);
          resolveUpTo(snapGen, true);
        } catch {
          if (dirty) continue;
          options.onFailed(confirmed);
          resolveUpTo(snapGen, false);
        }
      }
    } finally {
      pumping = false;
      if (dirty) void pump();
    }
  };

  return (previous: T, next: T): Promise<boolean> => {
    // While a burst is in flight, keep the pre-burst list. A later tap's
    // `previous` is already the optimistic roster and would hide that tap's diff.
    if (!pumping && !dirty) confirmed = previous;
    else if (confirmed === null) confirmed = previous;
    latest = next;
    dirty = true;
    const myGen = ++gen;
    const promise = new Promise<boolean>((resolve) => {
      waiters.push({ gen: myGen, resolve });
    });
    if (!pumping) void pump();
    return promise;
  };
}
