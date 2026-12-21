'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  Bell,
  Box,
  CalendarClock,
  LockKeyhole,
  Maximize2,
  Plus,
  QrCode,
  Search,
  UsersRound,
} from 'lucide-react';
import { money, type SpaceView } from '@/lib/spaces';
import { getAccentGlow, getAccentSecondary, getInitials, getRoomImage, roleLabel } from '@/lib/rooms';

type FilterKey = 'all' | 'personal' | 'owned' | 'shared';

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'all', label: 'All Rooms' },
  { key: 'personal', label: 'Personal' },
  { key: 'owned', label: 'Owned' },
  { key: 'shared', label: 'Shared' },
];

export function SpacesDashboard({
  spaces,
  userName,
}: {
  spaces: SpaceView[];
  userName: string;
}) {
  const [filter, setFilter] = useState<FilterKey>('all');
  const [dockedId, setDockedId] = useState<string | null>(null);

  const filtered = spaces.filter(space => {
    if (filter === 'all') return true;
    if (filter === 'personal') return space.kind === 'personal';
    if (filter === 'owned') return space.kind === 'shared' && space.role === 'owner';
    return space.kind === 'shared' && space.role !== 'owner';
  });

  const dockedSpace = dockedId ? spaces.find(s => s.id === dockedId) : undefined;
  const initials = getInitials(userName);
  const firstName = userName.split(/\s+/)[0] || userName;

  return (
    <>
      {/* Stitch Global Header */}
      <header className="stitch-header liquid-glass">
        <div className="stitch-header-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <span className="brand-mark" aria-hidden="true">
              <Box size={18} />
            </span>
            <div style={{ minWidth: 0 }}>
              <h1 style={{ fontSize: 17.5, lineHeight: 1.2 }}>Spaces</h1>
              <p className="muted" style={{ fontSize: 11.5 }}>
                {spaces.length} {spaces.length === 1 ? 'active room' : 'active rooms'}
              </p>
            </div>
          </div>

          <div className="stitch-header-right">
            <Link href="/search" className="stitch-icon-btn" aria-label="Global Search">
              <Search size={17} aria-hidden="true" />
            </Link>
            <Link href="/notifications" className="stitch-icon-btn" aria-label="Notifications">
              <Bell size={17} aria-hidden="true" />
            </Link>
            <Link
              href="/account"
              className="avatar-circle"
              style={{ width: 38, height: 38, fontSize: 12 }}
              aria-label={`Account for ${userName}`}
            >
              {initials}
            </Link>
          </div>
        </div>
      </header>

      <main className="stitch-main">
        {/* Greeting Row */}
        <section style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 }}>
          <div>
            <p className="muted small">Welcome, {firstName}</p>
            <h2 style={{ fontSize: 26, lineHeight: 1.18, fontWeight: 700 }}>Your Spaces</h2>
          </div>
          <div style={{ textAlign: 'right' }}>
            <p className="muted" style={{ fontSize: 11.5 }}>Rooms</p>
            <p className="mono" style={{ fontSize: 17, fontWeight: 600, color: 'var(--crystal-white)' }}>
              {spaces.length}
            </p>
          </div>
        </section>

        {/* Primary Actions Row: Create Space & Join Space */}
        <div className="quick-actions-grid">
          <Link href="/spaces/new" className="btn btn-primary">
            <Plus size={17} aria-hidden="true" />
            <span>Create Space</span>
          </Link>
          <Link href="/invite/join" className="btn btn-secondary">
            <QrCode size={17} aria-hidden="true" style={{ color: 'var(--platinum)' }} />
            <span>Join Space</span>
          </Link>
        </div>

        {/* Filter Chips */}
        <div className="filter-row" role="group" aria-label="Filter spaces">
          {FILTERS.map(item => {
            const active = filter === item.key;
            return (
              <button
                key={item.key}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setFilter(item.key);
                  setDockedId(null);
                }}
                className={`chip ${active ? 'chip-active' : 'chip-default'}`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Stitch Docked Room Workspace (appears when clicking a room card) */}
        {dockedSpace && (
          <section className="docked-row" aria-label={`${dockedSpace.name} quick preview`}>
            <button
              type="button"
              className="docked-mini liquid-glass"
              onClick={() => setDockedId(null)}
              aria-label="Restore all rooms"
            >
              <div className="docked-mini-img">
                <img src={getRoomImage(dockedSpace)} alt="" />
                <span className="docked-mini-expand" aria-hidden="true">
                  <Maximize2 size={12} />
                </span>
              </div>
              <p style={{ fontSize: 12, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {dockedSpace.name}
              </p>
              <p className="mono" style={{ fontSize: 11, color: 'var(--platinum)' }}>
                Docked
              </p>
            </button>

            <div className="stitch-card liquid-glass" style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <h3 style={{ fontSize: 16, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {dockedSpace.name}
                </h3>
                <span className={`badge ${dockedSpace.kind === 'personal' ? 'badge-champagne' : 'badge-platinum'}`}>
                  {roleLabel(dockedSpace.role, dockedSpace.kind)}
                </span>
              </div>
              <p className="mono" style={{ fontSize: 20, marginTop: 6, color: 'var(--ivory)' }}>
                {dockedSpace.budget_minor > 0
                  ? money(dockedSpace.budget_minor, dockedSpace.currency)
                  : `${dockedSpace.currency} · No budget`}
              </p>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6, margin: '10px 0' }}>
                <div className="stat-tile" style={{ textAlign: 'center', padding: '8px 4px' }}>
                  <strong>—</strong>
                  <span>Expenses</span>
                </div>
                <div className="stat-tile" style={{ textAlign: 'center', padding: '8px 4px' }}>
                  <strong>—</strong>
                  <span>Notes</span>
                </div>
                <div className="stat-tile" style={{ textAlign: 'center', padding: '8px 4px' }}>
                  <strong>—</strong>
                  <span>Files</span>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <Link href={`/spaces/${dockedSpace.id}`} className="btn btn-primary" style={{ flex: 1, minHeight: 38, padding: '6px 12px', fontSize: 12.5 }}>
                  Open Full Room
                </Link>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ minHeight: 38, padding: '6px 12px', fontSize: 12.5 }}
                  onClick={() => setDockedId(null)}
                >
                  All Rooms
                </button>
              </div>
            </div>
          </section>
        )}

        {/* 3D Architectural Room Cards */}
        {!dockedSpace && (
          <section className="room-grid" aria-label="3D Rooms" style={{ gridTemplateColumns: '1fr' }}>
            {filtered.map(space => {
              const isPersonal = space.kind === 'personal';
              const glow = isPersonal ? '#E5E9EF' : getAccentGlow(space.color);
              const accent2 = isPersonal ? '#454B55' : getAccentSecondary(space.color);

              return (
                <article
                  key={space.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setDockedId(space.id)}
                  onKeyDown={e => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setDockedId(space.id);
                    }
                  }}
                  className={`room-card${isPersonal ? ' personal' : ''}`}
                  style={
                    {
                      cursor: 'pointer',
                      minHeight: 192,
                      '--room-glow': glow,
                      '--room-accent-2': accent2,
                    } as React.CSSProperties
                  }
                >
                  <img src={getRoomImage(space)} alt="" className="room-card-img" loading="eager" />
                  <div className="room-card-scrim" aria-hidden="true" />
                  <div className="room-card-duo-light" aria-hidden="true" />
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
                      <span>
                        {isPersonal ? 'Personal Vault' : `Shared · ${roleLabel(space.role, space.kind)}`}
                      </span>
                    </span>

                    <span className="beacon" style={{ color: glow }} aria-hidden="true">
                      <span className="beacon-ring" />
                      <span className="beacon-dot" style={{ backgroundColor: glow }} />
                    </span>
                  </div>

                  <div className="room-card-bottom">
                    <div style={{ minWidth: 0 }}>
                      <div className="room-card-title">
                        {!isPersonal && <span aria-hidden="true" style={{ fontSize: 18 }}>{space.icon}</span>}
                        <h3>{space.name}</h3>
                      </div>
                      <p className="room-card-sub">
                        {isPersonal
                          ? 'Only you · Tap to dock'
                          : `${space.currency} · Tap to dock`}
                      </p>
                    </div>
                    <div className="room-card-right">
                      <p className="mono" style={{ fontSize: 16, fontWeight: 500, color: isPersonal ? 'var(--champagne)' : 'var(--crystal-white)' }}>
                        {space.budget_minor > 0 ? money(space.budget_minor, space.currency) : space.currency}
                      </p>
                      <p className="muted" style={{ fontSize: 11.5 }}>
                        {space.budget_minor > 0 ? 'Budget' : 'Room'}
                      </p>
                    </div>
                  </div>
                </article>
              );
            })}

            {filtered.length === 0 && (
              <div className="stitch-card liquid-glass empty-state">
                <div className="empty-icon">
                  <LockKeyhole size={20} aria-hidden="true" />
                </div>
                <h2>No spaces in this filter</h2>
                <p>
                  {filter === 'shared'
                    ? 'Spaces shared with you will appear here after invitations are enabled.'
                    : 'Create a shared room for Home, Family, Office, or a Trip.'}
                </p>
                <button type="button" className="btn btn-secondary" onClick={() => setFilter('all')}>
                  Show All Rooms
                </button>
              </div>
            )}
          </section>
        )}

        {/* Upcoming Reminders Section (Stitch faithful, zero fake items) */}
        <section className="stitch-card liquid-glass" aria-label="Upcoming Reminders">
          <div className="section-head" style={{ marginBottom: 10 }}>
            <h3 style={{ fontSize: 16 }}>Upcoming Reminders</h3>
            <Link href="/notifications" className="small" style={{ color: 'var(--platinum)', fontWeight: 600 }}>
              View All
            </Link>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div className="stitch-row-icon" aria-hidden="true">
              <CalendarClock size={17} />
            </div>
            <div>
              <p style={{ fontSize: 13.5, fontWeight: 600 }}>No reminders scheduled yet</p>
              <p className="muted small">Reminders and document expiries will appear here once added.</p>
            </div>
          </div>
        </section>
      </main>
    </>
  );
}
