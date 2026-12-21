'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import type { SpaceView } from '@/lib/spaces';
import { getInitials } from '@/lib/rooms';

type Node = {
  id: string;
  label: string;
  sub: string;
  kind: 'self' | 'room';
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  href: string;
};

export function PeopleGraph({
  userName,
  spaces,
}: {
  userName: string;
  spaces: SpaceView[];
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sharedSpaces = spaces.filter(s => s.kind === 'shared');
  const [selectedId, setSelectedId] = useState<string>('self');
  const nodesRef = useRef<Node[]>([]);

  useEffect(() => {
    const w = 360;
    const h = 290;
    const cx = w / 2;
    const cy = h / 2;

    const list: Node[] = [
      {
        id: 'self',
        label: getInitials(userName),
        sub: userName,
        kind: 'self',
        x: cx,
        y: cy,
        vx: 0,
        vy: 0,
        r: 34,
        href: '/account',
      },
      ...sharedSpaces.slice(0, 6).map((s, idx, arr) => {
        const angle = (Math.PI * 2 * idx) / Math.max(1, arr.length) - Math.PI / 2;
        const dist = 96;
        return {
          id: s.id,
          label: s.name.slice(0, 10),
          sub: s.role === 'owner' ? 'Owned shared space' : `Shared · ${s.role}`,
          kind: 'room' as const,
          x: cx + Math.cos(angle) * dist,
          y: cy + Math.sin(angle) * (dist * 0.8),
          vx: (Math.random() - 0.5) * 0.3,
          vy: (Math.random() - 0.5) * 0.3,
          r: 26,
          href: `/spaces/${s.id}/members`,
        };
      }),
    ];
    nodesRef.current = list;
  }, [userName, sharedSpaces.length]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const w = 360;
    const h = 290;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    let rafId = 0;
    let hidden = document.hidden;

    const render = () => {
      if (hidden) return;
      ctx.clearRect(0, 0, w, h);
      const nodes = nodesRef.current;
      const self = nodes[0];

      if (!reduced) {
        for (let i = 1; i < nodes.length; i++) {
          const n = nodes[i];
          n.x += n.vx;
          n.y += n.vy;
          if (n.x < n.r + 14 || n.x > w - n.r - 14) n.vx *= -1;
          if (n.y < n.r + 14 || n.y > h - n.r - 14) n.vy *= -1;
        }
      }

      // Delicate silver connection paths (solid & brighter when active)
      if (self) {
        for (let i = 1; i < nodes.length; i++) {
          const n = nodes[i];
          const active = n.id === selectedId;
          ctx.strokeStyle = active
            ? 'rgba(242, 244, 247, 0.72)'
            : 'rgba(185, 192, 202, 0.34)';
          ctx.lineWidth = active ? 1.8 : 1.05;
          if (!active) ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(self.x, self.y);
          ctx.lineTo(n.x, n.y);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }

      // Glossy platinum person node & smoked-glass room nodes
      for (const n of nodes) {
        const isSel = n.id === selectedId;
        const g = ctx.createRadialGradient(n.x - n.r * 0.32, n.y - n.r * 0.34, 3, n.x, n.y, n.r);
        if (n.kind === 'self') {
          g.addColorStop(0, '#F2F4F7');
          g.addColorStop(0.55, '#B9C0CA');
          g.addColorStop(1, '#454B55');
        } else {
          g.addColorStop(0, 'rgba(133, 141, 155, 0.45)');
          g.addColorStop(0.55, 'rgba(36, 39, 44, 0.92)');
          g.addColorStop(1, '#101114');
        }
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = isSel ? '#F2F4F7' : 'rgba(185, 192, 202, 0.42)';
        ctx.lineWidth = isSel ? 2.1 : 1;
        ctx.stroke();

        ctx.fillStyle = n.kind === 'self' ? '#050506' : '#F2F4F7';
        ctx.font = n.kind === 'self' ? '700 13px sans-serif' : '600 10.5px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(n.label, n.x, n.y);
      }

      if (!reduced) rafId = window.requestAnimationFrame(render);
    };

    const onClick = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * w;
      const y = ((e.clientY - rect.top) / rect.height) * h;
      for (const n of nodesRef.current) {
        if (Math.hypot(x - n.x, y - n.y) <= n.r + 6) {
          setSelectedId(n.id);
          return;
        }
      }
    };

    const onVis = () => {
      hidden = document.hidden;
      if (hidden) window.cancelAnimationFrame(rafId);
      else if (!reduced) rafId = window.requestAnimationFrame(render);
    };

    canvas.addEventListener('click', onClick);
    document.addEventListener('visibilitychange', onVis);
    render();

    return () => {
      window.cancelAnimationFrame(rafId);
      canvas.removeEventListener('click', onClick);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [selectedId, sharedSpaces.length]);

  const activeNode =
    nodesRef.current.find(n => n.id === selectedId) ||
    (selectedId === 'self'
      ? { id: 'self', label: getInitials(userName), sub: userName, kind: 'self', href: '/account' }
      : {
          id: sharedSpaces[0]?.id || 'self',
          label: sharedSpaces[0]?.name || userName,
          sub: 'Shared space',
          kind: 'room',
          href: sharedSpaces[0] ? `/spaces/${sharedSpaces[0].id}/members` : '/account',
        });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <section className="stitch-card liquid-glass" style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px 0' }}>
          <span className="small" style={{ color: 'var(--silver-frosted)', fontWeight: 600 }}>
            3D Shared Network · Tap any node
          </span>
          <span className="mono small muted">{sharedSpaces.length} shared</span>
        </div>
        <canvas
          ref={canvasRef}
          style={{ width: '100%', height: 290, display: 'block', cursor: 'pointer' }}
          aria-label="Authorised connection network of you and your shared spaces"
        />
      </section>

      <article className="stitch-card liquid-glass">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div className="avatar-circle" aria-hidden="true">
              {getInitials(activeNode.kind === 'self' ? userName : activeNode.label)}
            </div>
            <div>
              <h2 style={{ fontSize: 16 }}>{activeNode.kind === 'self' ? userName : activeNode.label}</h2>
              <p className="muted small">
                {activeNode.kind === 'self'
                  ? 'Your account · Personal Space is never shown on this graph'
                  : activeNode.sub}
              </p>
            </div>
          </div>
          <span className="badge badge-platinum">{activeNode.kind === 'self' ? 'You' : 'Room'}</span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 14 }}>
          <Link href={activeNode.href} className="btn btn-secondary" style={{ minHeight: 40, fontSize: 12.5 }}>
            {activeNode.kind === 'self' ? 'Open Account' : 'Members & Invite'}
          </Link>
          <Link
            href={sharedSpaces[0] ? `/spaces/${sharedSpaces[0].id}/settle-up` : '/spaces/new'}
            className="btn btn-primary"
            style={{ minHeight: 40, fontSize: 12.5 }}
          >
            {sharedSpaces[0] ? 'Settle Up' : 'Create Space'}
          </Link>
        </div>
      </article>
    </div>
  );
}
