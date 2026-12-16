import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from './supabase';

export type SideTimerMark = {
  tournamentId: string;
  running: boolean;
  at: number;
};

const CHANNEL = 'showdown-side-timer';
const listeners = new Set<(mark: SideTimerMark) => void>();
let channel: RealtimeChannel | null = null;
let latest: SideTimerMark | null = null;

function emit(mark: SideTimerMark) {
  latest = mark;
  listeners.forEach((listener) => listener(mark));
}

function ensureChannel(): RealtimeChannel {
  if (channel) return channel;
  channel = supabase.channel(CHANNEL);
  channel.on('broadcast', { event: 'mark' }, (message) => {
    const payload = message.payload as { tournamentId?: unknown; running?: unknown } | undefined;
    if (!payload || typeof payload.tournamentId !== 'string' || !payload.tournamentId) return;
    emit({
      tournamentId: payload.tournamentId,
      running: payload.running === true,
      at: Date.now(),
    });
  });
  void channel.subscribe();
  return channel;
}

/** Other phones hear which event owns the side clock, without touching the floor session. */
export function subscribeSideTimer(listener: (mark: SideTimerMark) => void): () => void {
  ensureChannel();
  listeners.add(listener);
  if (latest) listener(latest);
  return () => {
    listeners.delete(listener);
  };
}

export function publishSideTimer(tournamentId: string, running: boolean): void {
  emit({ tournamentId, running, at: Date.now() });
  void ensureChannel()
    .send({ type: 'broadcast', event: 'mark', payload: { tournamentId, running } })
    .catch(() => {
      /* the cashier on this device still reads the private clock */
    });
}
