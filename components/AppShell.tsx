'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Box, LayoutGrid, LockKeyhole, Plus, UserRound } from 'lucide-react';
import type { SpaceView } from '@/lib/spaces';
import { getInitials, getRoomImage } from '@/lib/rooms';
import { MotionBackground, MotionToggleButton } from './MotionCanvas';

type AppShellProps = {
  userName: string;
  spaces: SpaceView[];
  activeRoute: 'spaces' | 'room' | 'new' | 'account';
  activeSpaceId?: string;
  personalSpaceId?: string;
  subtitle?: string;
  children: ReactNode;
};

export function BrandMark() {
  return (
    <Link href="/" className="brand" aria-label="Spaces home">
      <span className="brand-mark" aria-hidden="true">
        <Box size={18} />
      </span>
      <span>Spaces</span>
    </Link>
  );
}

export function AppShell({
  userName,
  spaces,
  activeRoute,
  activeSpaceId,
  personalSpaceId,
  subtitle,
  children,
}: AppShellProps) {
  const [motionEnabled, setMotionEnabled] = useState(true);
  const initials = getInitials(userName);
  const roomTargetId = activeSpaceId || personalSpaceId || spaces[0]?.id;

  return (
    <>
      <MotionBackground enabled={motionEnabled} />
      <div className="app-shell">
        <aside className="sidebar" aria-label="Spaces sidebar navigation">
          <div className="sidebar-brand">
            <BrandMark />
          </div>

          <nav className="sidebar-nav" aria-label="Primary navigation">
            <Link
              href="/"
              className={`sidebar-link${activeRoute === 'spaces' ? ' active' : ''}`}
              aria-current={activeRoute === 'spaces' ? 'page' : undefined}
            >
              <LayoutGrid size={18} aria-hidden="true" />
              <span className="sidebar-link-name">All spaces</span>
            </Link>

            <div className="sidebar-label">Your rooms</div>
            {spaces.map(space => {
              const isSelected = activeRoute === 'room' && activeSpaceId === space.id;
              return (
                <Link
                  key={space.id}
                  href={`/spaces/${space.id}`}
                  className={`sidebar-link${isSelected ? ' active' : ''}`}
                  aria-current={isSelected ? 'page' : undefined}
                >
                  <img src={getRoomImage(space)} alt="" className="sidebar-thumb" />
                  <span className="sidebar-link-name">{space.name}</span>
                  {space.kind === 'personal' && (
                    <LockKeyhole size={13} aria-label="Private" style={{ color: 'var(--champagne)', flex: 'none' }} />
                  )}
                </Link>
              );
            })}

            <Link
              href="/spaces/new"
              className={`sidebar-link${activeRoute === 'new' ? ' active' : ''}`}
              aria-current={activeRoute === 'new' ? 'page' : undefined}
              style={{ marginTop: 8 }}
            >
              <Plus size={18} aria-hidden="true" />
              <span className="sidebar-link-name">Create space</span>
            </Link>
          </nav>

          <div className="sidebar-footer">
            <MotionToggleButton enabled={motionEnabled} onToggle={() => setMotionEnabled(v => !v)} />
            <Link
              href="/account"
              className={`sidebar-link${activeRoute === 'account' ? ' active' : ''}`}
              aria-current={activeRoute === 'account' ? 'page' : undefined}
            >
              <span className="avatar-circle" style={{ width: 32, height: 32, fontSize: 11.5 }} aria-hidden="true">
                {initials}
              </span>
              <span className="sidebar-link-name">{userName}</span>
            </Link>
          </div>
        </aside>

        <div className="main-area">
          <header className="mobile-topbar">
            <div>
              <BrandMark />
              {subtitle && <span className="mobile-topbar-sub" style={{ paddingLeft: 46 }}>{subtitle}</span>}
            </div>
            <div className="topbar-actions">
              <Link href="/account" className="avatar-circle" aria-label={`Account for ${userName}`}>
                {initials}
              </Link>
            </div>
          </header>

          <main className="page-container" id="main-content">
            {children}
          </main>

          <div className="floating-dock-wrap">
            <nav className="floating-dock liquid-glass-pill" aria-label="Mobile navigation">
              <Link
                href="/"
                className={`dock-item${activeRoute === 'spaces' ? ' active' : ''}`}
                aria-current={activeRoute === 'spaces' ? 'page' : undefined}
              >
                <LayoutGrid size={18} aria-hidden="true" />
                <span>Spaces</span>
              </Link>

              {roomTargetId && (
                <Link
                  href={`/spaces/${roomTargetId}`}
                  className={`dock-item${activeRoute === 'room' ? ' active' : ''}`}
                  aria-current={activeRoute === 'room' ? 'page' : undefined}
                >
                  <Box size={18} aria-hidden="true" />
                  <span>Room</span>
                </Link>
              )}

              <Link
                href="/account"
                className={`dock-item${activeRoute === 'account' ? ' active' : ''}`}
                aria-current={activeRoute === 'account' ? 'page' : undefined}
              >
                <UserRound size={18} aria-hidden="true" />
                <span>Account</span>
              </Link>

              <Link
                href="/spaces/new"
                className="dock-fab"
                aria-label="Create new space"
              >
                <Plus size={20} aria-hidden="true" />
              </Link>
            </nav>
          </div>
        </div>
      </div>
    </>
  );
}
