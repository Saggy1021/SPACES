'use client';

import { useRef, type PointerEvent as ReactPointerEvent } from 'react';
import Link from 'next/link';
import { ArrowUpRight, LockKeyhole, UsersRound } from 'lucide-react';
import { money, type SpaceView } from '@/lib/spaces';
import { getAccentGlow, getAccentSecondary, getRoomImage, roleLabel } from '@/lib/rooms';

export function RoomCard({ space }: { space: SpaceView }) {
  const isPersonal = space.kind === 'personal';
  const img = getRoomImage(space);
  const glow = isPersonal ? '#E5E9EF' : getAccentGlow(space.color);
  const accent2 = isPersonal ? '#454B55' : getAccentSecondary(space.color);
  const cardRef = useRef<HTMLAnchorElement>(null);

  const onPointerMove = (e: ReactPointerEvent<HTMLAnchorElement>) => {
    const el = cardRef.current;
    if (!el || e.pointerType !== 'mouse') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const rect = el.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    const rx = (0.5 - py) * 6.5;
    const ry = (px - 0.5) * 8.5;
    el.style.setProperty('--rx', `${rx.toFixed(2)}deg`);
    el.style.setProperty('--ry', `${ry.toFixed(2)}deg`);
    el.style.setProperty('--gx', `${(px * 100).toFixed(1)}%`);
    el.style.setProperty('--gy', `${(py * 100).toFixed(1)}%`);
    el.style.setProperty('--glare-o', '1');
  };

  const onPointerLeave = () => {
    const el = cardRef.current;
    if (!el) return;
    el.style.setProperty('--rx', '0deg');
    el.style.setProperty('--ry', '0deg');
    el.style.setProperty('--glare-o', '0');
  };

  return (
    <Link
      ref={cardRef}
      href={`/spaces/${space.id}`}
      className={`room-card room-card-3d${isPersonal ? ' personal' : ''}`}
      aria-label={`Open ${space.name}`}
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
      style={
        {
          '--room-glow': glow,
          '--room-accent-2': accent2,
        } as React.CSSProperties
      }
    >
      <img src={img} alt="" className="room-card-img" loading="eager" decoding="async" />
      <div className="room-card-scrim" aria-hidden="true" />
      <div className="room-card-duo-light" aria-hidden="true" />
      <div className="room-card-glare" aria-hidden="true" />
      <div className="room-card-rim" aria-hidden="true" />

      <div className="room-card-top">
        <span
          className={`badge liquid-glass-chip ${
            isPersonal
              ? 'badge-champagne'
              : space.role === 'owner'
                ? 'badge-platinum'
                : 'badge-muted'
          }`}
        >
          {isPersonal ? (
            <LockKeyhole size={12} aria-hidden="true" />
          ) : (
            <UsersRound size={12} aria-hidden="true" />
          )}
          <span>{isPersonal ? 'Private Vault' : `Shared · ${roleLabel(space.role, space.kind)}`}</span>
        </span>

        <span className="beacon" style={{ color: glow }} aria-hidden="true">
          <span className="beacon-ring" />
          <span className="beacon-dot" style={{ backgroundColor: glow }} />
        </span>
      </div>

      <div className="room-card-bottom">
        <div style={{ minWidth: 0 }}>
          <div className="room-card-title">
            {!isPersonal && (
              <span aria-hidden="true" style={{ fontSize: 19 }}>
                {space.icon}
              </span>
            )}
            <h3>{space.name}</h3>
          </div>
          <p className="room-card-sub">
            {isPersonal
              ? 'Only you can access this space'
              : `${space.currency} · ${space.timezone}`}
          </p>
        </div>

        <div className="room-card-right">
          <p
            className="mono"
            style={{
              fontSize: 16,
              fontWeight: 500,
              color: isPersonal ? 'var(--champagne)' : 'var(--crystal-white)',
            }}
          >
            {space.budget_minor > 0 ? money(space.budget_minor, space.currency) : space.currency}
          </p>
          <p
            className="muted"
            style={{ fontSize: 11.5, display: 'inline-flex', alignItems: 'center', gap: 2 }}
          >
            {space.budget_minor > 0 ? 'Budget' : 'Open'} <ArrowUpRight size={12} aria-hidden="true" />
          </p>
        </div>
      </div>
    </Link>
  );
}
