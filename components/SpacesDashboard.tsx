'use client';

import { useState } from 'react';
import Link from 'next/link';
import { LockKeyhole, Plus, ShieldCheck } from 'lucide-react';
import type { SpaceView } from '@/lib/spaces';
import { RoomCard } from './RoomCard';

type FilterKey = 'all' | 'personal' | 'owned' | 'shared';

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'all', label: 'All rooms' },
  { key: 'personal', label: 'Personal' },
  { key: 'owned', label: 'Owned' },
  { key: 'shared', label: 'Shared' },
];

export function SpacesDashboard({
  spaces,
  userName,
  todayLabel,
}: {
  spaces: SpaceView[];
  userName: string;
  todayLabel: string;
}) {
  const [filter, setFilter] = useState<FilterKey>('all');

  const filtered = spaces.filter(space => {
    if (filter === 'all') return true;
    if (filter === 'personal') return space.kind === 'personal';
    if (filter === 'owned') return space.kind === 'shared' && space.role === 'owner';
    return space.kind === 'shared' && space.role !== 'owner';
  });

  const personalCount = spaces.filter(s => s.kind === 'personal').length;
  const sharedCount = spaces.filter(s => s.kind === 'shared').length;

  return (
    <>
      <section className="hero-row">
        <div>
          <p className="eyebrow">{todayLabel} · Welcome, {userName}</p>
          <h1>Your Spaces</h1>
        </div>
        <div className="hero-meta">
          <p className="mono muted small">{personalCount} private · {sharedCount} shared</p>
        </div>
      </section>

      <div className="quick-actions-grid">
        <Link href="/spaces/new" className="btn btn-primary">
          <Plus size={18} aria-hidden="true" />
          <span>Create Space</span>
        </Link>
        <div
          className="btn btn-secondary"
          aria-disabled="true"
          style={{ opacity: 0.7, cursor: 'default' }}
          title="Invitations and join codes arrive in a later release."
        >
          <ShieldCheck size={17} aria-hidden="true" style={{ color: 'var(--primary)' }} />
          <span>Invites soon</span>
        </div>
      </div>

      <div className="filter-row" role="group" aria-label="Filter spaces">
        {FILTERS.map(item => {
          const active = filter === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setFilter(item.key)}
              aria-pressed={active}
              className={`chip ${active ? 'chip-active' : 'chip-default'}`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      <section className="section-block" aria-label="Space rooms">
        {filtered.length > 0 ? (
          <div className="room-grid">
            {filtered.map(space => (
              <RoomCard key={space.id} space={space} />
            ))}
            {filter === 'all' && (
              <Link href="/spaces/new" className="create-room-tile">
                <span className="create-room-icon" aria-hidden="true">
                  <Plus size={20} />
                </span>
                <strong>Create a shared space</strong>
                <span className="muted small">Home, Family, Office, Trip or custom</span>
              </Link>
            )}
          </div>
        ) : (
          <div className="liquid-glass glass-card empty-state">
            <div className="empty-icon">
              <LockKeyhole size={22} aria-hidden="true" />
            </div>
            <h2>No spaces in this filter</h2>
            <p>
              {filter === 'shared'
                ? 'Spaces shared with you by others will appear here once invitations are released.'
                : 'Create a shared space for Home, Family, Office or a Trip.'}
            </p>
            <button type="button" className="btn btn-secondary" onClick={() => setFilter('all')}>
              Show all spaces
            </button>
          </div>
        )}
      </section>

      <section className="liquid-glass banner" aria-label="Privacy guarantee">
        <LockKeyhole size={20} aria-hidden="true" />
        <div>
          <strong>Personal Space is permanently private</strong>
          <p>
            Invitations to shared spaces never grant access to your Personal Space.
            Expenses, files, notes and invitations will roll out in upcoming verified slices.
          </p>
        </div>
      </section>
    </>
  );
}
