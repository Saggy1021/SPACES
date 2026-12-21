'use client';

import { useEffect, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';

function prefersReducedMotion() {
  if (typeof window === 'undefined') return true;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

type BurstParticle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  radius: number;
  color: string;
};

/**
 * Liquid Mercury ambient wave field:
 * Graphite (#454B55), liquid mercury (#858D9B), polished platinum (#B9C0CA),
 * crystal white (#F2F4F7), and rare pale champagne (#C7BDA9) sparkles
 * fading calmly into absolute black (#050506).
 */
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
    let pointerX = 0.5;
    let pointerY = 0.5;
    const bursts: BurstParticle[] = [];
    const MAX_BURSTS = 96;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const spawnBurst = (x: number, y: number, count = 12) => {
      const colors = ['#E5E9EF', '#B9C0CA', '#858D9B', '#F2F4F7', '#C7BDA9'];
      for (let i = 0; i < count; i++) {
        if (bursts.length >= MAX_BURSTS) bursts.shift();
        const angle = (Math.PI * 2 * i) / count + Math.random() * 0.3;
        const speed = 1.2 + Math.random() * 2.5;
        const c = i % 9 === 0 ? '#C7BDA9' : colors[i % 4];
        bursts.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 0.4,
          life: 1,
          radius: 1.1 + Math.random() * 1.6,
          color: c,
        });
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      const isInteractive = target?.closest('a, button, .room-card, .chip, input[type="radio"]');
      spawnBurst(e.clientX, e.clientY, isInteractive ? 14 : 7);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (width > 0 && height > 0) {
        pointerX = e.clientX / width;
        pointerY = e.clientY / height;
      }
    };

    const draw = () => {
      if (hidden) return;
      ctx.clearRect(0, 0, width, height);
      time += 0.011;

      const cols = width < 640 ? 15 : 22;
      const rows = width < 640 ? 12 : 16;
      const tiltX = (pointerX - 0.5) * 22;
      const tiltY = (pointerY - 0.5) * 14;

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const nx = (c / (cols - 1)) * 2 - 1;
          const nz = r / (rows - 1);
          const wave = Math.sin(nx * 3.0 + time) * Math.cos(nz * 4.2 - time * 0.68) * 14;
          const perspective = 0.34 + nz * 0.86;
          const sx = width * 0.5 + nx * width * 0.64 * perspective + tiltX * nz;
          const sy = height * 0.2 + nz * height * 0.78 + wave * perspective + tiltY * nz;

          const edgeFade = Math.max(0, 1 - Math.abs(nx) * 0.6);
          const alpha = (0.06 + nz * 0.19) * edgeFade;
          const radius = 0.95 + nz * 1.15;

          const seed = c * 7 + r * 13;
          if (seed % 37 === 0) {
            ctx.fillStyle = `rgba(199, 189, 169, ${alpha * 1.05})`; // rare pale champagne glint
          } else if (seed % 11 === 0) {
            ctx.fillStyle = `rgba(242, 244, 247, ${alpha * 1.1})`; // crystal white glint
          } else if ((c + r) % 2 === 0) {
            ctx.fillStyle = `rgba(185, 192, 202, ${alpha})`; // polished platinum
          } else {
            ctx.fillStyle = `rgba(133, 141, 155, ${alpha * 0.92})`; // liquid mercury
          }

          ctx.beginPath();
          ctx.arc(sx, sy, radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      for (let i = bursts.length - 1; i >= 0; i--) {
        const p = bursts[i];
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.05;
        p.life -= 0.026;
        if (p.life <= 0) {
          bursts.splice(i, 1);
          continue;
        }
        ctx.globalAlpha = p.life * 0.85;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      rafId = window.requestAnimationFrame(draw);
    };

    const onVisibility = () => {
      hidden = document.hidden;
      if (hidden) window.cancelAnimationFrame(rafId);
      else rafId = window.requestAnimationFrame(draw);
    };

    resize();
    window.addEventListener('resize', resize, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    rafId = window.requestAnimationFrame(draw);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [enabled]);

  if (!enabled) return null;
  return (
    <>
      <div className="ambient-orbs" aria-hidden="true">
        <span className="ambient-orb orb-silver" />
        <span className="ambient-orb orb-titanium" />
      </div>
      <div className="metal-grain" aria-hidden="true" />
      <canvas ref={canvasRef} className="motion-canvas-bg" aria-hidden="true" />
    </>
  );
}

/**
 * Liquid Mercury 3D Suspended Artefact:
 * Reflective silver, polished platinum, dark titanium, crystal-white sparkles,
 * and precision-milled black-chrome orbital rings. No oversized bright glow.
 */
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

    const size = 256;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const COUNT = 176;
    const pts = Array.from({ length: COUNT }, (_, i) => {
      const phi = Math.acos(1 - (2 * (i + 0.5)) / COUNT);
      const theta = Math.PI * (1 + Math.sqrt(5)) * i;
      return { phi, theta };
    });

    let rafId = 0;
    let t = 0;
    let hidden = document.hidden;
    let dragging = false;
    let lastX = 0;
    let dragOffset = 0;

    const onDown = (e: PointerEvent) => {
      dragging = true;
      lastX = e.clientX;
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      dragOffset += (e.clientX - lastX) * 0.012;
      lastX = e.clientX;
    };
    const onUp = () => {
      dragging = false;
    };

    const drawRing = (
      cx: number,
      cy: number,
      rx: number,
      ryScale: number,
      rotation: number,
      highlight: string,
      chrome: string
    ) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rotation);
      ctx.scale(1, ryScale);

      ctx.strokeStyle = chrome;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = highlight;
      ctx.lineWidth = 1.15;
      ctx.beginPath();
      ctx.arc(0, 0, rx, t * 1.25, t * 1.25 + Math.PI * 0.56);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(229, 233, 239, 0.42)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.arc(0, 0, rx, t * 1.25 + Math.PI, t * 1.25 + Math.PI * 1.24);
      ctx.stroke();

      ctx.restore();
    };

    const render = () => {
      if (hidden) return;
      if (!dragging) t += 0.011;
      ctx.clearRect(0, 0, size, size);
      const cx = size / 2;
      const cy = size / 2;
      const r = 78;
      const tiltY = 0.24;
      const cosT = Math.cos(tiltY);
      const sinT = Math.sin(tiltY);

      // Subtle restrained metallic reflection halo
      const aura = ctx.createRadialGradient(cx, cy, r * 0.2, cx, cy, r + 26);
      aura.addColorStop(0, 'rgba(185, 192, 202, 0.14)');
      aura.addColorStop(0.55, 'rgba(69, 75, 85, 0.12)');
      aura.addColorStop(1, 'rgba(5, 5, 6, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(cx, cy, r + 26, 0, Math.PI * 2);
      ctx.fill();

      // Precision black-chrome orbital rings
      drawRing(
        cx,
        cy,
        r + 24,
        0.31,
        -0.36 + Math.sin(t * 0.4) * 0.05,
        'rgba(242, 244, 247, 0.72)',
        'rgba(48, 52, 59, 0.92)'
      );
      drawRing(
        cx,
        cy,
        r + 16,
        0.28,
        0.48 + Math.cos(t * 0.35) * 0.05,
        'rgba(185, 192, 202, 0.58)',
        'rgba(36, 39, 44, 0.92)'
      );

      // Liquid-metal sphere core (obsidian to mirror silver specular highlight)
      const core = ctx.createRadialGradient(cx - 18, cy - 22, 4, cx, cy, r * 0.62);
      core.addColorStop(0, 'rgba(242, 244, 247, 0.36)');
      core.addColorStop(0.28, 'rgba(133, 141, 155, 0.28)');
      core.addColorStop(0.68, 'rgba(36, 39, 44, 0.46)');
      core.addColorStop(1, 'rgba(5, 5, 6, 0)');
      ctx.fillStyle = core;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.62, 0, Math.PI * 2);
      ctx.fill();

      const projected = pts.map((p, idx) => {
        const x0 = r * Math.sin(p.phi) * Math.cos(p.theta + t + dragOffset);
        const y0 = r * Math.cos(p.phi);
        const z0 = r * Math.sin(p.phi) * Math.sin(p.theta + t + dragOffset);
        const y = y0 * cosT - z0 * sinT;
        const z = y0 * sinT + z0 * cosT;
        return { x: cx + x0, y: cy + y, z, idx };
      });
      projected.sort((a, b) => a.z - b.z);

      for (const p of projected) {
        const scale = (p.z + r * 2) / (r * 3);
        const rad = 1.0 + scale * 1.9;

        if (p.idx % 31 === 0) {
          ctx.fillStyle = `rgba(199, 189, 169, ${0.42 + scale * 0.52})`; // pale champagne glint
        } else if (p.idx % 9 === 0) {
          ctx.fillStyle = `rgba(242, 244, 247, ${0.38 + scale * 0.62})`; // crystal white
        } else if (p.idx % 3 === 0) {
          ctx.fillStyle = `rgba(69, 75, 85, ${0.42 + scale * 0.48})`; // brushed titanium
        } else if (p.idx % 2 === 0) {
          ctx.fillStyle = `rgba(185, 192, 202, ${0.28 + scale * 0.68})`; // polished platinum
        } else {
          ctx.fillStyle = `rgba(133, 141, 155, ${0.26 + scale * 0.62})`; // liquid mercury
        }

        ctx.beginPath();
        ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
        ctx.fill();
      }

      rafId = window.requestAnimationFrame(render);
    };

    const onVisibility = () => {
      hidden = document.hidden;
      if (hidden) window.cancelAnimationFrame(rafId);
      else rafId = window.requestAnimationFrame(render);
    };

    canvas.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', onUp, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    rafId = window.requestAnimationFrame(render);

    return () => {
      window.cancelAnimationFrame(rafId);
      canvas.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [reduced]);

  return (
    <div className="motion-orb-wrap" aria-hidden="true">
      <div className="orb-halo" />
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
      title={enabled ? 'Pause ambient reflections and particles' : 'Enable ambient reflections and particles'}
    >
      <Sparkles size={14} aria-hidden="true" />
      <span>{enabled ? 'Motion On' : 'Motion Off'}</span>
    </button>
  );
}
