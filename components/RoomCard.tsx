import Link from 'next/link';
import { ArrowUpRight, LockKeyhole, UsersRound } from 'lucide-react';
import { money, type SpaceView } from '@/lib/spaces';
import { getAccentGlow, getRoomImage, roleLabel } from '@/lib/rooms';

export function RoomCard({ space }: { space: SpaceView }) {
  const isPersonal = space.kind === 'personal';
  const img = getRoomImage(space);
  const glow = isPersonal ? '#57F1DB' : getAccentGlow(space.color);

  return (
    <Link
      href={`/spaces/${space.id}`}
      className={`room-card${isPersonal ? ' personal' : ''}`}
      aria-label={`Open ${space.name}`}
    >
      <img src={img} alt="" className="room-card-img" loading="eager" decoding="async" />
      <div className="room-card-scrim" aria-hidden="true" />

      <div className="room-card-top">
        <span className={`badge ${isPersonal ? 'badge-primary' : space.role === 'owner' ? 'badge-secondary' : 'badge-muted'}`}>
          {isPersonal ? <LockKeyhole size={12} aria-hidden="true" /> : <UsersRound size={12} aria-hidden="true" />}
          <span>{isPersonal ? 'Personal · Private' : `Shared · ${roleLabel(space.role, space.kind)}`}</span>
        </span>

        <span className="beacon" style={{ color: glow }} aria-hidden="true">
          <span className="beacon-ring" />
          <span className="beacon-dot" style={{ backgroundColor: glow }} />
        </span>
      </div>

      <div className="room-card-bottom">
        <div style={{ minWidth: 0 }}>
          <div className="room-card-title">
            <span aria-hidden="true" style={{ fontSize: 18 }}>
              {isPersonal ? '' : space.icon}
            </span>
            <h3>{space.name}</h3>
          </div>
          <p className="room-card-sub">
            {isPersonal
              ? 'Only you can access this space'
              : `${space.currency} · ${space.timezone}`}
          </p>
        </div>

        <div className="room-card-right">
          <p className="mono" style={{ fontSize: 15, fontWeight: 500, color: isPersonal ? 'var(--primary)' : 'var(--on-surface)' }}>
            {space.budget_minor > 0 ? money(space.budget_minor, space.currency) : space.currency}
          </p>
          <p className="muted" style={{ fontSize: 11.5, display: 'inline-flex', alignItems: 'center', gap: 2 }}>
            {space.budget_minor > 0 ? 'Budget' : 'Open'} <ArrowUpRight size={12} aria-hidden="true" />
          </p>
        </div>
      </div>
    </Link>
  );
}
