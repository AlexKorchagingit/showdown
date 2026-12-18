/**
 * Collapse a burst of roster edits into one save.
 * With `delayMs`, the save waits until edits have been quiet for that long.
 * A second edit that arrives while the first save is in flight is sent once,
 * after that save, on top of the confirmed roster — not as a parallel rewrite.
 */
export type RosterSaveSubmit<T> = ((previous: T, next: T) => Promise<boolean>) & {
  /**
   * While a save is waiting or in flight, project `remote` for display.
   * Does not change the roster that will be written.
   */
  overlayPending: (
    remote: T,
    project: (confirmed: T, latest: T, remote: T) => T,
  ) => T | null;
};

export function createRosterSaveQueue<T>(options: {
  save: (previous: T, next: T) => Promise<T>;
  onSaved: (saved: T, latest: boolean) => void;
  onFailed: (confirmed: T) => void;
  delayMs?: number;
}): RosterSaveSubmit<T> {
  let confirmed: T | null = null;
  let latest: T | null = null;
  let dirty = false;
  let pumping = false;
  let gen = 0;
  let holdUntil = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const waiters: { gen: number; resolve: (ok: boolean) => void }[] = [];
  const delayMs = Math.max(0, options.delayMs ?? 0);

  const resolveUpTo = (snapGen: number, ok: boolean) => {
    for (let index = waiters.length - 1; index >= 0; index -= 1) {
      const waiter = waiters[index];
      if (!waiter || waiter.gen > snapGen) continue;
      waiters.splice(index, 1);
      waiter.resolve(ok);
    }
  };

  const schedule = () => {
    if (pumping) return;
    if (timer !== null) clearTimeout(timer);
    const wait = Math.max(0, holdUntil - Date.now());
    if (wait === 0) {
      timer = null;
      void pump();
      return;
    }
    timer = setTimeout(() => {
      timer = null;
      void pump();
    }, wait);
  };

  const pump = async () => {
    if (pumping) return;
    pumping = true;
    try {
      while (dirty && confirmed !== null && latest !== null) {
        if (Date.now() < holdUntil) break;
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
      if (dirty) schedule();
    }
  };

  const submit = (previous: T, next: T): Promise<boolean> => {
    // While a burst is in flight, keep the pre-burst list. A later tap's
    // `previous` is already the optimistic roster and would hide that tap's diff.
    if (!pumping && !dirty) confirmed = previous;
    else if (confirmed === null) confirmed = previous;
    latest = next;
    dirty = true;
    holdUntil = Date.now() + delayMs;
    const myGen = ++gen;
    const promise = new Promise<boolean>((resolve) => {
      waiters.push({ gen: myGen, resolve });
    });
    schedule();
    return promise;
  };

  submit.overlayPending = (remote: T, project: (confirmed: T, latest: T, remote: T) => T) => {
    if (confirmed === null || latest === null || (!dirty && !pumping)) return null;
    return project(confirmed, latest, remote);
  };

  return submit;
}
