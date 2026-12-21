import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  CalendarDays,
  FolderOpen,
  LayoutGrid,
  LockKeyhole,
  Receipt,
  Settings,
  ShieldCheck,
  StickyNote,
  Wallet,
} from 'lucide-react';
import { loadSessionAndSpaces } from '@/lib/data';
import { isUUID, money } from '@/lib/spaces';
import { getRoomImage, roleLabel } from '@/lib/rooms';
import { AppShell } from '@/components/AppShell';
import { ProblemView } from '@/components/EntryView';

export const dynamic = 'force-dynamic';

const UPCOMING_MODULES = [
  { key: 'expenses', label: 'Expenses', slice: 'Slice 2', icon: Receipt },
  { key: 'files', label: 'Files', slice: 'Slice 3', icon: FolderOpen },
  { key: 'notes', label: 'Notes', slice: 'Slice 4', icon: StickyNote },
  { key: 'calendar', label: 'Calendar', slice: 'Slice 4', icon: CalendarDays },
] as const;

export default async function SpaceOverviewPage({
  params,
}: {
  params: Promise<{ spaceId: string }>;
}) {
  const { spaceId } = await params;
  const session = await loadSessionAndSpaces();
  if (session.status === 'unconfigured' || session.status === 'unauthenticated') redirect('/');
  if (session.status === 'error') return <ProblemView message={session.message} />;

  const space = isUUID(spaceId) ? session.spaces.find(s => s.id === spaceId) : undefined;

  if (!space) {
    return (
      <AppShell
        userName={session.user.name}
        spaces={session.spaces}
        activeRoute="room"
        personalSpaceId={session.personal.id}
        subtitle="Unavailable"
      >
        <div className="liquid-glass glass-card empty-state">
          <div className="empty-icon">
            <LockKeyhole size={24} aria-hidden="true" />
          </div>
          <h1>Space unavailable</h1>
          <p>This space does not exist or you no longer have access.</p>
          <Link href="/" className="btn btn-primary" style={{ marginTop: 6 }}>
            Return to your spaces
          </Link>
        </div>
      </AppShell>
    );
  }

  const isPersonal = space.kind === 'personal';
  const canEdit = space.role === 'owner' || space.role === 'admin';
  const img = getRoomImage(space);

  return (
    <AppShell
      userName={session.user.name}
      spaces={session.spaces}
      activeRoute="room"
      activeSpaceId={space.id}
      personalSpaceId={session.personal.id}
      subtitle={space.name}
    >
      {/* Docked 3D Room Header */}
      <header className="room-header-card">
        <div className="room-header-left">
          <Link href="/" className="room-thumb" aria-label="Switch space">
            <img src={img} alt="" />
            <span className="room-thumb-overlay" aria-hidden="true">
              <LayoutGrid size={16} />
            </span>
          </Link>
          <div className="room-title-block">
            <div className="room-title-line">
              {!isPersonal && <span aria-hidden="true" style={{ fontSize: 20 }}>{space.icon}</span>}
              <h1>{space.name}</h1>
              <span className={`badge ${isPersonal ? 'badge-primary' : 'badge-secondary'}`}>
                {isPersonal ? <LockKeyhole size={11} aria-hidden="true" /> : null}
                <span>{roleLabel(space.role, space.kind)}</span>
              </span>
            </div>
            <p className="muted small">
              {isPersonal ? 'Personal Space · Permanently private' : `Shared space · ${space.currency}`}
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <Link href="/" className="btn btn-secondary">
            <LayoutGrid size={16} aria-hidden="true" />
            <span>All spaces</span>
          </Link>
          {canEdit && (
            <Link href={`/spaces/${space.id}/settings`} className="btn btn-secondary">
              <Settings size={16} aria-hidden="true" />
              <span>Settings</span>
            </Link>
          )}
        </div>
      </header>

      {/* In-Space Tab Bar (future modules truthfully marked as Soon) */}
      <nav className="space-tabs" aria-label="Space modules">
        <span className="space-tab active" aria-current="page">
          Overview
        </span>
        {UPCOMING_MODULES.map(mod => (
          <span
            key={mod.key}
            className="space-tab upcoming"
            aria-disabled="true"
            title={`${mod.label} arrives in ${mod.slice}.`}
          >
            <span>{mod.label}</span>
            <span className="tab-soon">Soon</span>
          </span>
        ))}
      </nav>

      {/* Privacy Banner */}
      {isPersonal ? (
        <section className="liquid-glass banner" aria-label="Personal privacy notice">
          <LockKeyhole size={20} aria-hidden="true" />
          <div>
            <strong>Private by design</strong>
            <p>
              Only your account can open this space. Invitations to shared spaces never grant access here.
              Optional extra reauthentication lock is not enabled yet.
            </p>
          </div>
        </section>
      ) : (
        <section className="liquid-glass banner secondary" aria-label="Shared access notice">
          <ShieldCheck size={20} aria-hidden="true" />
          <div>
            <strong>Membership protected</strong>
            <p>
              Access is enforced by database security rules. Member invitations and role management arrive in Slice 6.
            </p>
          </div>
        </section>
      )}

      {/* Real Budget & Space Summary */}
      <section className="liquid-glass glass-card" aria-label="Monthly budget">
        <div className="budget-summary">
          <div>
            <p className="muted small">Monthly budget</p>
            <p className="budget-value">
              {space.budget_minor > 0 ? money(space.budget_minor, space.currency) : 'No budget set'}
            </p>
            <p className="muted small">
              Live spending totals begin once Expenses are added in Slice 2.
            </p>
          </div>
          <div className="empty-icon" aria-hidden="true">
            <Wallet size={22} />
          </div>
        </div>

        <div className="budget-meta-grid">
          <div className="stat-tile">
            <span>Currency</span>
            <strong>{space.currency}</strong>
          </div>
          <div className="stat-tile">
            <span>Timezone</span>
            <strong>{space.timezone}</strong>
          </div>
        </div>
      </section>

      {/* Upcoming Module Roadmap (truthful, no fake activity) */}
      <section className="liquid-glass glass-card" aria-label="Upcoming modules">
        <div className="section-head" style={{ marginBottom: 14 }}>
          <h2>Ready for upcoming modules</h2>
          <span className="badge badge-muted mono">Slice 1</span>
        </div>
        <div className="module-roadmap-grid">
          {UPCOMING_MODULES.map(mod => {
            const Icon = mod.icon;
            return (
              <div key={mod.key} className="roadmap-tile">
                <div className="roadmap-tile-head">
                  <Icon size={17} style={{ color: 'var(--primary)' }} aria-hidden="true" />
                  <span className="mono muted" style={{ fontSize: 11 }}>{mod.slice}</span>
                </div>
                <strong style={{ fontSize: 13.5 }}>{mod.label}</strong>
                <span className="muted" style={{ fontSize: 12 }}>Not active yet</span>
              </div>
            );
          })}
        </div>
      </section>
    </AppShell>
  );
}
