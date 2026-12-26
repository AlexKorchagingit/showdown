import { useEffect, useRef, useState } from 'react';
import { DenominationMark } from './DenominationMark';

type DrawResult = {
  result_id: string;
  denomination: number;
  can_redraw: boolean;
};

const OPEN_DISTANCE = 140;
const OPEN_PROGRESS = 0.82;
const MIN_UP = 72;
const MIN_RIGHT = 16;

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function EnvelopeDraw({
  disabled,
  blockedReason,
  availableDraws,
  denominations,
  onDraw,
  onRedraw,
}: {
  disabled: boolean;
  blockedReason: string | null;
  availableDraws: number;
  denominations: number[];
  onDraw: () => Promise<DrawResult>;
  onRedraw: (resultId: string) => Promise<DrawResult>;
}) {
  const [selected, setSelected] = useState<number | null>(null);
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<DrawResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const start = useRef<{ x: number; y: number } | null>(null);
  const travel = useRef({ dx: 0, dy: 0 });
  const progressRef = useRef(0);
  const dragged = useRef(false);
  const returnFrame = useRef<number | null>(null);

  const setGestureProgress = (next: number) => {
    progressRef.current = next;
    setProgress(next);
  };

  const stopReturn = () => {
    if (returnFrame.current != null) {
      cancelAnimationFrame(returnFrame.current);
      returnFrame.current = null;
    }
  };

  const resetGesture = () => {
    stopReturn();
    setGestureProgress(0);
    start.current = null;
    travel.current = { dx: 0, dy: 0 };
  };

  const returnGesture = () => {
    stopReturn();
    start.current = null;
    const from = progressRef.current;
    if (from <= 0 || prefersReducedMotion()) {
      setGestureProgress(0);
      return;
    }
    const started = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - started) / 280);
      const eased = 1 - (1 - t) * (1 - t);
      setGestureProgress(from * (1 - eased));
      if (t < 1) returnFrame.current = requestAnimationFrame(tick);
      else returnFrame.current = null;
    };
    returnFrame.current = requestAnimationFrame(tick);
  };

  useEffect(() => {
    if (!infoOpen) return;
    const close = () => setInfoOpen(false);
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [infoOpen]);

  useEffect(() => () => stopReturn(), []);

  const finishOpen = async () => {
    if (busy || disabled) return;
    setBusy(true);
    setError(null);
    try {
      const drawn = await onDraw();
      setResult(drawn);
      setGestureProgress(1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось вытянуть конверт');
      resetGesture();
      setSelected(null);
    } finally {
      setBusy(false);
    }
  };

  const gestureCompleted = () => {
    const { dx, dy } = travel.current;
    return progressRef.current >= OPEN_PROGRESS && dy >= MIN_UP && dx >= MIN_RIGHT;
  };

  const onPointerDown = (event: React.PointerEvent) => {
    if (selected == null || result || busy) return;
    stopReturn();
    dragged.current = false;
    travel.current = { dx: 0, dy: 0 };
    start.current = { x: event.clientX, y: event.clientY };
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: React.PointerEvent) => {
    if (!start.current || result) return;
    const dx = event.clientX - start.current.x;
    const dy = start.current.y - event.clientY;
    travel.current = { dx, dy };
    if (Math.hypot(dx, dy) > 8) dragged.current = true;
    const up = Math.max(0, dy);
    const right = Math.max(0, dx);
    setGestureProgress(Math.max(0, Math.min(1, (up + right * 0.35) / OPEN_DISTANCE)));
  };

  const onPointerUp = () => {
    if (!start.current || result) return;
    if (gestureCompleted()) void finishOpen();
    else returnGesture();
  };

  if (result) {
    return (
      <div className="relative overflow-hidden rounded-2xl px-5 py-8 text-center space-y-5" style={{ background: '#1A1411', border: '1px solid rgba(217,153,98,0.35)', boxShadow: '0 0 28px rgba(242,216,167,0.28)' }}>
        <span aria-hidden className="pointer-events-none absolute left-[18%] top-8 h-1.5 w-1.5 rounded-full" style={{ background: '#F2D8A7', boxShadow: '0 0 10px #F2D8A7' }} />
        <span aria-hidden className="pointer-events-none absolute right-[22%] top-12 h-1 w-1 rounded-full" style={{ background: '#D99962', boxShadow: '0 0 8px #D99962' }} />
        <span aria-hidden className="pointer-events-none absolute left-[30%] bottom-16 h-1 w-1 rounded-full" style={{ background: '#F2D8A7' }} />
        <p className="text-[11px] font-700 uppercase tracking-[0.18em]" style={{ color: '#A39B98' }}>Ваш конверт</p>
        <DenominationMark value={result.denomination} />
        <p className="text-[14px] font-700 text-white">+{result.denomination} очков</p>
        <div className="flex flex-col gap-2">
          {result.can_redraw ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                void onRedraw(result.result_id)
                  .then((next) => setResult(next))
                  .catch((err) => setError(err instanceof Error ? err.message : 'Не удалось перетянуть'))
                  .finally(() => setBusy(false));
              }}
              className="w-full py-3 rounded-xl text-[14px] font-700"
              style={{ background: 'rgba(217,153,98,0.14)', color: '#F2D8A7', border: '1px solid rgba(217,153,98,0.4)' }}
            >
              Перетянуть
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => {
              setResult(null);
              setSelected(null);
              resetGesture();
            }}
            className="w-full py-3 rounded-xl text-[14px] font-700 text-[#0A0908]"
            style={{ background: 'linear-gradient(to right, #8C4C27, #D99962)' }}
          >
            Понятно
          </button>
        </div>
        {error ? <p className="text-[12px]" style={{ color: '#f87171' }}>{error}</p> : null}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-[13px] font-700 text-white">Доступно попыток: {availableDraws}</p>
        <button
          type="button"
          aria-label="Какие номиналы есть в наборе"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={() => setInfoOpen((open) => !open)}
          className="w-8 h-8 rounded-full text-[13px] font-800"
          style={{ border: '1px solid rgba(217,153,98,0.45)', color: '#F2D8A7' }}
        >
          i
        </button>
      </div>
      {infoOpen ? (
        <div className="rounded-xl px-4 py-3 flex flex-wrap gap-3" style={{ background: '#1A1411', border: '1px solid rgba(217,153,98,0.25)' }}>
          {denominations.length === 0 ? (
            <span className="text-[12px]" style={{ color: '#A39B98' }}>Набор ещё не сформирован</span>
          ) : denominations.map((value) => <DenominationMark key={value} value={value} compact />)}
        </div>
      ) : null}
      {blockedReason ? (
        <p className="rounded-xl px-4 py-3 text-[13px] font-600" style={{ background: 'rgba(217,153,98,0.08)', color: '#F2D8A7' }}>
          {blockedReason}
        </p>
      ) : null}
      <div className="grid grid-cols-3 gap-3 md:grid-cols-3 md:max-w-xl md:mx-auto">
        {Array.from({ length: 9 }, (_, index) => {
          const active = selected === index;
          const faded = selected != null && !active;
          return (
            <button
              key={index}
              type="button"
              disabled={disabled || busy || result != null}
              onClick={() => {
                if (disabled) return;
                if (dragged.current) {
                  dragged.current = false;
                  return;
                }
                if (selected === index) {
                  void finishOpen();
                  return;
                }
                setSelected(index);
                resetGesture();
              }}
              onPointerDown={active ? onPointerDown : undefined}
              onPointerMove={active ? onPointerMove : undefined}
              onPointerUp={active ? onPointerUp : undefined}
              onPointerCancel={active ? returnGesture : undefined}
              className="relative aspect-[3/4] rounded-xl overflow-hidden transition-all"
              style={{
                opacity: faded ? 0.28 : 1,
                transform: active ? `translate(${progress * 10}px, ${-8 - progress * 18}px) scale(${1.04 + progress * 0.08})` : undefined,
                background: 'linear-gradient(160deg, #2A211D, #120E0C)',
                border: active ? '1px solid #F2D8A7' : '1px solid rgba(217,153,98,0.28)',
                boxShadow: active ? '0 12px 28px rgba(0,0,0,0.45)' : 'none',
                touchAction: active ? 'none' : 'manipulation',
              }}
            >
              <span
                className="absolute inset-x-3 top-3 h-8 rounded-sm"
                style={{
                  background: '#E7D3B0',
                  transform: `translate(${progress * 8}px, ${progress * -46}px)`,
                  opacity: 0.35 + progress * 0.65,
                }}
              />
              <span className="absolute inset-x-0 bottom-3 text-[10px] font-700 tracking-[0.16em]" style={{ color: '#D99962' }}>
                SD
              </span>
            </button>
          );
        })}
      </div>
      {selected != null ? (
        <div className="flex flex-col items-center gap-1" data-swipe-arrow>
          <svg width="54" height="42" viewBox="0 0 54 42" aria-hidden>
            <path
              d="M10 34 C 16 22, 28 14, 40 12"
              fill="none"
              stroke="#F2D8A7"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <path d="M34 8 L42 12 L35 18" fill="none" stroke="#F2D8A7" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <p className="text-center text-[12px] font-700" style={{ color: '#F2D8A7' }}>
            Проведите вверх
          </p>
        </div>
      ) : null}
      {error ? <p className="text-center text-[12px]" style={{ color: '#f87171' }}>{error}</p> : null}
    </div>
  );
}
