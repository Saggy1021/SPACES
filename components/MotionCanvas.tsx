'use client';

import { useEffect, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';

function prefersReducedMotion() {
  if (typeof window === 'undefined') return true;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function MotionBackground({ enabled = true }: { enabled?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!enabled || prefersReducedMotion()) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let width = 0;
    let height = 0;
    let time = 0;
    let hidden = document.hidden;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const draw = () => {
      if (hidden) return;
      ctx.clearRect(0, 0, width, height);
      time += 0.012;

      const cols = width < 640 ? 12 : 16;
      const rows = width < 640 ? 10 : 12;

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const nx = (c / (cols - 1)) * 2 - 1;
          const nz = r / (rows - 1);
          const wave = Math.sin(nx * 3.0 + time) * Math.cos(nz * 4.2 - time * 0.75) * 14;
          const perspective = 0.36 + nz * 0.82;
          const sx = width * 0.5 + nx * width * 0.6 * perspective;
          const sy = height * 0.22 + nz * height * 0.72 + wave * perspective;
          const alpha = 0.05 + nz * 0.14;
          ctx.fillStyle =
            (c + r) % 5 === 0
              ? `rgba(157, 223, 46, ${alpha})`
              : `rgba(87, 241, 219, ${alpha})`;
          ctx.beginPath();
          ctx.arc(sx, sy, 0.95 + nz * 1.0, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      rafId = window.requestAnimationFrame(draw);
    };

    const onVisibility = () => {
      hidden = document.hidden;
      if (hidden) {
        window.cancelAnimationFrame(rafId);
      } else {
        rafId = window.requestAnimationFrame(draw);
      }
    };

    resize();
    window.addEventListener('resize', resize, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    rafId = window.requestAnimationFrame(draw);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [enabled]);

  if (!enabled) return null;
  return <canvas ref={canvasRef} className="motion-canvas-bg" aria-hidden="true" />;
}

export function ParticleOrb() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReduced(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    if (reduced) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = 212;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const pts = Array.from({ length: 112 }, (_, i) => {
      const phi = Math.acos(1 - (2 * (i + 0.5)) / 112);
      const theta = Math.PI * (1 + Math.sqrt(5)) * i;
      return { phi, theta };
    });

    let rafId = 0;
    let t = 0;
    let hidden = document.hidden;

    const render = () => {
      if (hidden) return;
      t += 0.014;
      ctx.clearRect(0, 0, size, size);
      const cx = size / 2;
      const cy = size / 2;
      const r = 74;

      pts.forEach((p, idx) => {
        const x = r * Math.sin(p.phi) * Math.cos(p.theta + t);
        const y = r * Math.cos(p.phi);
        const z = r * Math.sin(p.phi) * Math.sin(p.theta + t);
        const scale = (z + r * 2) / (r * 3);
        ctx.fillStyle =
          idx % 4 === 0
            ? `rgba(157, 223, 46, ${0.22 + scale * 0.68})`
            : `rgba(87, 241, 219, ${0.18 + scale * 0.72})`;
        ctx.beginPath();
        ctx.arc(cx + x, cy + y, 1.15 + scale * 1.5, 0, Math.PI * 2);
        ctx.fill();
      });

      rafId = window.requestAnimationFrame(render);
    };

    const onVisibility = () => {
      hidden = document.hidden;
      if (hidden) {
        window.cancelAnimationFrame(rafId);
      } else {
        rafId = window.requestAnimationFrame(render);
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    rafId = window.requestAnimationFrame(render);

    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [reduced]);

  return (
    <div className="motion-orb-wrap" aria-hidden="true">
      {reduced ? (
        <div className="motion-orb-fallback" />
      ) : (
        <canvas ref={canvasRef} className="motion-orb-canvas" />
      )}
    </div>
  );
}

export function MotionToggleButton({
  enabled,
  onToggle,
}: {
  enabled: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className="motion-toggle"
      onClick={onToggle}
      aria-pressed={enabled}
      title={enabled ? 'Pause ambient background motion' : 'Enable ambient background motion'}
    >
      <Sparkles size={14} aria-hidden="true" />
      <span>{enabled ? 'Motion On' : 'Motion Off'}</span>
    </button>
  );
}
