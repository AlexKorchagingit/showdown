import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { DenominationMark } from './DenominationMark';
import { DenominationTable, type DenominationTotal } from './DenominationTable';

type DrawResult = {
  result_id: string;
  denomination: number;
};

type Phase = 'idle' | 'confirm' | 'opening' | 'revealed';

const SPARKS = [
  { x: '18%', y: '22%', delay: 0 },
  { x: '78%', y: '18%', delay: 0.08 },
  { x: '28%', y: '70%', delay: 0.14 },
  { x: '70%', y: '66%', delay: 0.2 },
  { x: '48%', y: '12%', delay: 0.05 },
  { x: '12%', y: '48%', delay: 0.18 },
  { x: '86%', y: '46%', delay: 0.11 },
  { x: '54%', y: '78%', delay: 0.16 },
];

function EnvelopeFace({
  lifted,
  opening,
  revealed,
  denomination,
  reduced,
}: {
  lifted: boolean;
  opening: boolean;
  revealed: boolean;
  denomination: number | null;
  reduced: boolean;
}) {
  return (
    <div className="relative h-full w-full" style={{ perspective: 700 }}>
      <div
        className="absolute inset-0 rounded-[10px]"
        style={{
          background:
            'linear-gradient(165deg, #3a2c24 0%, #1a120e 42%, #0d0908 100%)',
          boxShadow: lifted
            ? '0 18px 28px rgba(0,0,0,0.55), inset 0 1px 0 rgba(242,216,167,0.28)'
            : '0 8px 14px rgba(0,0,0,0.4), inset 0 1px 0 rgba(242,216,167,0.16)',
          border: '1px solid rgba(217,153,98,0.38)',
        }}
      />
      <div
        className="absolute inset-[5px] rounded-[7px]"
        style={{
          background:
            'repeating-linear-gradient(135deg, rgba(242,216,167,0.05) 0 2px, transparent 2px 7px), linear-gradient(180deg, #241914, #120d0b)',
          boxShadow: 'inset 0 0 0 1px rgba(217,153,98,0.16)',
        }}
      />
      <motion.div
        className="absolute left-[8%] right-[8%] top-[38%] h-[46%] rounded-sm"
        initial={false}
        animate={{
          y: revealed ? (reduced ? -8 : -28) : 10,
          opacity: revealed ? 1 : 0,
        }}
        transition={{ duration: reduced ? 0.12 : 0.55, delay: revealed && !reduced ? 0.28 : 0 }}
        style={{
          background: 'linear-gradient(180deg, #f3e2c0, #d7b98a)',
          boxShadow: '0 8px 16px rgba(0,0,0,0.35)',
        }}
      >
        {denomination != null ? (
          <div className="flex h-full items-center justify-center">
            <DenominationMark value={denomination} compact />
          </div>
        ) : null}
      </motion.div>
      <motion.div
        className="absolute inset-x-0 top-0 h-[52%] origin-top"
        initial={false}
        animate={{ rotateX: opening || revealed ? (reduced ? -20 : -158) : 0 }}
        transition={{ duration: reduced ? 0.12 : 0.7, ease: [0.22, 1, 0.36, 1] }}
        style={{
          transformStyle: 'preserve-3d',
          background: 'linear-gradient(180deg, #4a3428 0%, #2a1c16 70%, #1a120e 100%)',
          clipPath: 'polygon(0 0, 100% 0, 50% 100%)',
          boxShadow: '0 6px 10px rgba(0,0,0,0.28)',
          borderTop: '1px solid rgba(242,216,167,0.28)',
        }}
      />
      <div
        className="absolute left-1/2 top-[46%] flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full text-[10px] font-800 tracking-[0.12em]"
        style={{
          background: 'radial-gradient(circle at 35% 30%, #f2d8a7, #8c4c27 70%)',
          color: '#1a100c',
          boxShadow: '0 0 10px rgba(242,216,167,0.35)',
          opacity: opening || revealed ? 0 : 1,
        }}
      >
        SD
      </div>
    </div>
  );
}

export function EnvelopeDraw({
  disabled,
  blockedReason,
  drawnCount,
  knockoutCount,
  availableDraws,
  denominationTotals,
  onDraw,
}: {
  disabled: boolean;
  blockedReason: string | null;
  drawnCount: number;
  knockoutCount: number;
  availableDraws: number;
  denominationTotals: DenominationTotal[];
  onDraw: () => Promise<DrawResult>;
}) {
  const reduced = useReducedMotion() === true;
  const [selected, setSelected] = useState<number | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [result, setResult] = useState<DrawResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const lock = useRef(false);

  useEffect(() => {
    if (!infoOpen) return;
    const close = () => setInfoOpen(false);
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [infoOpen]);

  const reset = (keepError = false) => {
    lock.current = false;
    setSelected(null);
    setPhase('idle');
    setResult(null);
    if (!keepError) setError(null);
  };

  const confirmDraw = async () => {
    if (lock.current || disabled || selected == null || phase !== 'confirm') return;
    lock.current = true;
    setPhase('opening');
    setError(null);
    try {
      const drawn = await onDraw();
      setResult(drawn);
      setPhase('revealed');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось вытянуть конверт');
      reset(true);
    }
  };

  if (phase === 'revealed' && result) {
    return (
      <div
        className="relative overflow-hidden rounded-2xl px-5 py-8 text-center"
        style={{
          background: '#1A1411',
          border: '1px solid rgba(217,153,98,0.35)',
          boxShadow: '0 0 36px rgba(242,216,167,0.28)',
        }}
      >
        {!reduced
          ? SPARKS.map((spark) => (
              <motion.span
                key={`${spark.x}-${spark.y}`}
                aria-hidden
                className="pointer-events-none absolute h-1.5 w-1.5 rounded-full"
                initial={{ opacity: 0, scale: 0.4 }}
                animate={{ opacity: [0, 1, 0], scale: [0.4, 1.3, 0.6], y: [-4, -16] }}
                transition={{ duration: 1.1, delay: 0.35 + spark.delay }}
                style={{
                  left: spark.x,
                  top: spark.y,
                  background: '#F2D8A7',
                  boxShadow: '0 0 10px #F2D8A7',
                }}
              />
            ))
          : null}
        <div className="mx-auto mt-8 h-44 w-32">
          <EnvelopeFace lifted opening revealed denomination={result.denomination} reduced={reduced} />
        </div>
        <p className="mt-4 text-[11px] font-700 uppercase tracking-[0.18em]" style={{ color: '#A39B98' }}>
          Ваш конверт
        </p>
        <motion.div
          className="mt-5"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: reduced ? 0.1 : 0.45, delay: reduced ? 0 : 0.45 }}
        >
          <DenominationMark value={result.denomination} />
          <p className="mt-2 text-[16px] font-800 text-white">+{result.denomination} очков</p>
        </motion.div>
        <button
          type="button"
          onClick={() => reset()}
          className="mt-6 w-full py-3 rounded-xl text-[14px] font-700 text-[#0A0908]"
          style={{ background: 'linear-gradient(to right, #8C4C27, #D99962)' }}
        >
          Понятно
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-[13px] font-700 text-white">
          Вытянуто {drawnCount} из {knockoutCount}
        </p>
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
      {infoOpen ? <DenominationTable rows={denominationTotals} /> : null}
      {blockedReason ? (
        <p className="rounded-xl px-4 py-3 text-[13px] font-600" style={{ background: 'rgba(217,153,98,0.08)', color: '#F2D8A7' }}>
          {blockedReason}
        </p>
      ) : (
        <p className="text-[12px]" style={{ color: '#A39B98' }}>
          Свободных попыток: {availableDraws}. Подтверждение тратит одну попытку.
        </p>
      )}
      <div className="grid grid-cols-3 gap-3 md:max-w-xl md:mx-auto">
        {Array.from({ length: 9 }, (_, index) => {
          const active = selected === index;
          const faded = selected != null && !active;
          return (
            <motion.button
              key={index}
              type="button"
              disabled={disabled || phase !== 'idle' || result != null}
              onClick={() => {
                if (disabled || phase !== 'idle' || lock.current) return;
                setSelected(index);
                setPhase('confirm');
                setError(null);
              }}
              className="relative aspect-[3/4] rounded-xl"
              animate={
                reduced
                  ? { opacity: faded ? 0.28 : 1, scale: active ? 1.06 : 1, y: active ? -6 : 0 }
                  : {
                      opacity: faded ? 0.28 : 1,
                      scale: active ? 1.12 : 1,
                      y: active ? -10 : [0, -3, 0],
                      rotate: active ? 0 : index % 2 === 0 ? [-0.6, 0.6, -0.6] : [0.6, -0.6, 0.6],
                    }
              }
              transition={
                reduced || active || faded
                  ? { duration: 0.28 }
                  : { duration: 3.6 + (index % 3) * 0.4, repeat: Infinity, ease: 'easeInOut' }
              }
              style={{
                zIndex: active ? 2 : 1,
                filter: faded ? 'brightness(0.55)' : 'none',
              }}
            >
              <EnvelopeFace
                lifted={active}
                opening={active && phase === 'opening'}
                revealed={false}
                denomination={null}
                reduced={reduced}
              />
            </motion.button>
          );
        })}
      </div>
      {createPortal(
        <AnimatePresence>
          {phase === 'confirm' || phase === 'opening' ? (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-[60] flex items-end justify-center bg-black/55 px-4"
              style={{ paddingBottom: 'max(5.5rem, calc(env(safe-area-inset-bottom, 0px) + 4.5rem))' }}
            >
              <motion.div
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 16 }}
                className="w-full max-w-md rounded-2xl px-4 py-4 space-y-3"
                style={{ background: '#1A1411', border: '1px solid rgba(217,153,98,0.28)' }}
              >
                <p className="text-center text-[16px] font-800 text-white">Подтверждаем?</p>
                <p className="text-center text-[12px]" style={{ color: '#A39B98' }}>
                  Подтверждение использует одну попытку.
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={phase === 'opening'}
                    onClick={() => {
                      if (phase !== 'confirm') return;
                      setSelected(null);
                      setPhase('idle');
                    }}
                    className="flex-1 py-3 rounded-xl text-[14px] font-700"
                    style={{ background: '#2A211D', color: '#F2D8A7' }}
                  >
                    Назад
                  </button>
                  <button
                    type="button"
                    disabled={phase === 'opening'}
                    onClick={() => {
                      void confirmDraw();
                    }}
                    className="flex-1 py-3 rounded-xl text-[14px] font-700 text-[#0A0908]"
                    style={{ background: 'linear-gradient(to right, #8C4C27, #D99962)' }}
                  >
                    {phase === 'opening' ? 'Открываем…' : 'Подтвердить'}
                  </button>
                </div>
              </motion.div>
            </motion.div>
          ) : null}
        </AnimatePresence>,
        document.body,
      )}
      {error ? <p className="text-center text-[12px]" style={{ color: '#f87171' }}>{error}</p> : null}
    </div>
  );
}
