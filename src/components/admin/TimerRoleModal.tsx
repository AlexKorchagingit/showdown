interface Props {
  title: string;
  body: string;
  primaryLabel: string;
  secondaryLabel: string;
  onPrimary: () => void;
  onSecondary: () => void;
  onClose: () => void;
}

export function TimerRoleModal({
  title,
  body,
  primaryLabel,
  secondaryLabel,
  onPrimary,
  onSecondary,
  onClose,
}: Props) {
  return (
    <div
      className="absolute inset-0 z-[80] flex items-center justify-center px-6 bg-black/70"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[340px] rounded-2xl p-5 bg-[#231A16]/95 backdrop-blur-md border border-[#D99962]/30"
        style={{ boxShadow: '0 12px 40px rgba(0,0,0,0.6)' }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="timer-role-title"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id="timer-role-title" className="text-[16px] font-900 text-white uppercase tracking-wide">
          {title}
        </h2>
        <p className="text-[13px] font-400 leading-relaxed mt-2 mb-5" style={{ color: '#A39B98' }}>
          {body}
        </p>
        <div className="space-y-2">
          <button
            type="button"
            onClick={onPrimary}
            className="w-full h-12 rounded-xl text-[14px] font-800 text-[#0A0908] active:scale-[0.98]"
            style={{ background: 'linear-gradient(to right, #8C4C27, #D99962)' }}
          >
            {primaryLabel}
          </button>
          <button
            type="button"
            onClick={onSecondary}
            className="w-full h-12 rounded-xl text-[14px] font-800 active:scale-[0.98]"
            style={{
              background: 'rgba(255,255,255,0.06)',
              color: '#F2D8A7',
              border: '1px solid rgba(217,153,98,0.28)',
            }}
          >
            {secondaryLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
