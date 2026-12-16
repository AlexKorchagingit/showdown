export function TimerRunningBadge({ separate = false }: { separate?: boolean }) {
  if (separate) {
    return (
      <span className="bg-[#D99962]/20 text-[#F2D8A7] border border-[#D99962]/60 px-2 py-1 rounded text-xs animate-pulse uppercase font-bold shrink-0">
        Отдельный таймер
      </span>
    );
  }
  return (
    <span className="bg-green-500/20 text-green-400 border border-green-500/50 px-2 py-1 rounded text-xs animate-pulse uppercase font-bold shrink-0">
      Таймер запущен
    </span>
  );
}
