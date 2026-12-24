import { memo, useEffect, useRef } from 'react';

type Flake = {
  x: number;
  y: number;
  radius: number;
  speed: number;
  drift: number;
  phase: number;
  opacity: number;
};

function makeFlakes(width: number, height: number, hall: boolean): Flake[] {
  const count = hall ? 18 : 12;
  return Array.from({ length: count }, (_, index) => ({
    x: ((index * 47) % 100) / 100 * width,
    y: ((index * 29) % 100) / 100 * height,
    radius: hall && index % 4 === 0 ? 5.5 : 2.4 + (index % 3) * 0.8,
    speed: 22 + (index % 5) * 7,
    drift: ((index % 5) - 2) * 10,
    phase: index * 0.7,
    opacity: 0.38 + (index % 4) * 0.1,
  }));
}

function drawFlakes(ctx: CanvasRenderingContext2D, flakes: Flake[]) {
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.fillStyle = '#f7fbff';
  for (const flake of flakes) {
    ctx.globalAlpha = flake.opacity * 0.35;
    ctx.beginPath();
    ctx.arc(flake.x, flake.y, flake.radius * 1.7, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = flake.opacity;
    ctx.beginPath();
    ctx.arc(flake.x, flake.y, flake.radius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/** One canvas, a handful of dots. The clock can tick without rebuilding snow. */
export const Snowfall = memo(function Snowfall({ hall = false }: { hall?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const host = canvas?.parentElement;
    if (!canvas || !host) return;

    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let flakes: Flake[] = [];
    let width = 0;
    let height = 0;
    let frame = 0;
    let last = 0;
    let running = true;

    const fit = () => {
      width = host.clientWidth;
      height = host.clientHeight;
      canvas.width = Math.max(1, width);
      canvas.height = Math.max(1, height);
      flakes = makeFlakes(width, height, hall);
      drawFlakes(ctx, flakes);
    };

    const tick = (now: number) => {
      if (!running) return;
      frame = window.requestAnimationFrame(tick);
      if (document.visibilityState !== 'visible') return;
      if (now - last < 33) return;
      const dt = Math.min(0.05, (now - last) / 1000 || 0.033);
      last = now;
      for (const flake of flakes) {
        flake.y += flake.speed * dt;
        flake.x += Math.sin(now / 900 + flake.phase) * flake.drift * dt;
        if (flake.y - flake.radius > height) {
          flake.y = -flake.radius;
          flake.x = Math.random() * width;
        }
        if (flake.x < -8) flake.x = width + 8;
        if (flake.x > width + 8) flake.x = -8;
      }
      drawFlakes(ctx, flakes);
    };

    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(host);
    if (!reduced) frame = window.requestAnimationFrame(tick);

    return () => {
      running = false;
      window.cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [hall]);

  return (
    <canvas
      ref={canvasRef}
      className="pointer-events-none absolute inset-0 z-[45] h-full w-full"
      aria-hidden
    />
  );
});
