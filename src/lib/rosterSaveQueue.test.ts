import { describe, expect, it, vi } from 'vitest';
import { createRosterSaveQueue } from './rosterSaveQueue';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('createRosterSaveQueue', () => {
  it('sends a burst as one save and keeps the later edit until that save finishes', async () => {
    const calls: Array<[string, string]> = [];
    const first = deferred<string>();
    const second = deferred<string>();
    const saved: Array<[string, boolean]> = [];
    const queue = createRosterSaveQueue<string>({
      save: (previous, next) => {
        calls.push([previous, next]);
        return calls.length === 1 ? first.promise : second.promise;
      },
      onSaved: (value, latest) => saved.push([value, latest]),
      onFailed: () => {},
    });

    const firstDone = queue('server', 'a');
    const secondDone = queue('server', 'a+b');
    expect(calls).toEqual([['server', 'a']]);

    first.resolve('server-a');
    await firstDone;
    expect(saved).toEqual([['server-a', false]]);
    expect(calls).toEqual([['server', 'a'], ['server-a', 'a+b']]);

    second.resolve('server-ab');
    await expect(secondDone).resolves.toBe(true);
    expect(saved[1]).toEqual(['server-ab', true]);
  });

  it('reports failure without dropping a newer edit that is still waiting', async () => {
    const first = deferred<string>();
    const second = deferred<string>();
    let saves = 0;
    const failed: string[] = [];
    const queue = createRosterSaveQueue<string>({
      save: () => {
        saves += 1;
        return saves === 1 ? first.promise : second.promise;
      },
      onSaved: () => {},
      onFailed: (confirmed) => failed.push(confirmed),
    });

    const early = queue('server', 'a');
    const later = queue('server', 'a+b');
    first.reject(new Error('slow'));
    second.resolve('server-ab');
    await expect(early).resolves.toBe(true);
    await expect(later).resolves.toBe(true);
    expect(failed).toEqual([]);
    expect(saves).toBe(2);
  });

  it('waits through a burst and writes the latest roster once', async () => {
    vi.useFakeTimers();
    try {
      const calls: Array<[string, string]> = [];
      const queue = createRosterSaveQueue<string>({
        delayMs: 500,
        save: async (previous, next) => {
          calls.push([previous, next]);
          return next;
        },
        onSaved: () => {},
        onFailed: () => {},
      });

      const first = queue('server', 'a');
      await vi.advanceTimersByTimeAsync(400);
      const second = queue('server', 'a+b');
      await vi.advanceTimersByTimeAsync(499);
      expect(calls).toEqual([]);
      await vi.advanceTimersByTimeAsync(1);
      await expect(first).resolves.toBe(true);
      await expect(second).resolves.toBe(true);
      expect(calls).toEqual([['server', 'a+b']]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows a newer server roster without changing the unsaved batch', async () => {
    vi.useFakeTimers();
    try {
      const calls: Array<[string, string]> = [];
      const queue = createRosterSaveQueue<string>({
        delayMs: 500,
        save: async (previous, next) => {
          calls.push([previous, next]);
          return next;
        },
        onSaved: () => {},
        onFailed: () => {},
      });

      expect(queue.overlayPending('remote', (confirmed, latest) => `${confirmed}|${latest}`)).toBeNull();
      const done = queue('server', 'local');
      expect(queue.overlayPending(
        'remote',
        (confirmed, latest, remote) => `${confirmed}+${latest}+${remote}`,
      )).toBe('server+local+remote');
      await vi.advanceTimersByTimeAsync(500);
      await done;
      expect(calls).toEqual([['server', 'local']]);
    } finally {
      vi.useRealTimers();
    }
  });
});
