import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  FileUp,
  LockKeyhole,
  PlusCircle,
  ScanLine,
  Settings,
  StickyNote,
  Users,
} from 'lucide-react';
import { loadSessionAndSpaces } from '@/lib/data';
import { isUUID, money } from '@/lib/spaces';
import { getRoomImage, roleLabel } from '@/lib/rooms';
import { StitchPage } from '@/components/StitchShell';
import { SpaceTabs } from '@/components/SpaceTabs';
import { ProblemView } from '@/components/EntryView';

export const dynamic = 'force-dynamic';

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
      <StitchPage withDock dockActive="room" roomHref={`/spaces/${session.personal.id}`} quickSpaceId={session.personal.id}>
        <main className="stitch-main" style={{ paddingTop: 48 }}>
          <div className="stitch-card liquid-glass empty-state">
            <div className="empty-icon">
              <LockKeyhole size={22} aria-hidden="true" />
            </div>
            <h1>Space unavailable</h1>
            <p>This space does not exist or you no longer have access.</p>
            <Link href="/" className="btn btn-primary" style={{ marginTop: 6 }}>
              Return to All Spaces
            </Link>
          </div>
        </main>
      </StitchPage>
    );
  }

  const isPersonal = space.kind === 'personal';
  const canEdit = space.role === 'owner' || space.role === 'admin';
  const monthLabel = new Intl.DateTimeFormat('en-IN', {
    month: 'long',
    year: 'numeric',
    timeZone: space.timezone || 'Asia/Kolkata',
  }).format(new Date());

  return (
    <StitchPage
      withDock
      dockActive="room"
      roomHref={`/spaces/${space.id}`}
      quickSpaceId={space.id}
    >
      {/* Stitch Sticky Room Header with Docked 3D Thumbnail + 5 Tabs */}
      <header className="stitch-header liquid-glass">
        <div className="stitch-header-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <Link href="/" className="room-thumb" aria-label="Switch Space" style={{ width: 48, height: 40 }}>
              <img src={getRoomImage(space)} alt="" />
              <span className="room-thumb-overlay" aria-hidden="true">
                <ArrowLeftRight size={14} />
              </span>
            </Link>
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <h1 style={{ fontSize: 17.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {space.name}
                </h1>
                {isPersonal && (
                  <LockKeyhole size={13} style={{ color: 'var(--champagne)', flex: 'none' }} aria-label="Private" />
                )}
              </div>
              <p className="muted" style={{ fontSize: 11.5 }}>
                {isPersonal ? 'Personal · Owner only' : `Shared · ${roleLabel(space.role, space.kind)}`}
              </p>
            </div>
          </div>

          <div className="stitch-header-right">
            {isPersonal ? (
              <Link href="/personal/unlock" className="stitch-icon-btn" aria-label="Vault Lock">
                <LockKeyhole size={16} aria-hidden="true" />
              </Link>
            ) : (
              <Link href={`/spaces/${space.id}/members`} className="stitch-icon-btn" aria-label="Members">
                <Users size={16} aria-hidden="true" />
              </Link>
            )}
            {canEdit && (
              <Link href={`/spaces/${space.id}/settings`} className="stitch-icon-btn" aria-label="Space Settings">
                <Settings size={16} aria-hidden="true" />
              </Link>
            )}
          </div>
        </div>

        <SpaceTabs spaceId={space.id} active="overview" />
      </header>

      <main className="stitch-main">
        {/* Month Selector & Liquid Budget Ring Card (matches space_overview/code.html) */}
        <article className="stitch-card liquid-glass" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span className="stitch-icon-btn sm" aria-hidden="true">
              <ChevronLeft size={15} />
            </span>
            <span style={{ fontSize: 14, fontWeight: 600 }}>{monthLabel}</span>
            <span className="stitch-icon-btn sm" aria-hidden="true">
              <ChevronRight size={15} />
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14 }}>
            <div>
              <p className="muted small">Monthly budget</p>
              <p className="mono" style={{ fontSize: 25, fontWeight: 600, color: 'var(--crystal-white)', margin: '3px 0' }}>
                {space.budget_minor > 0 ? money(space.budget_minor, space.currency) : 'No budget'}
              </p>
              <p className="small" style={{ color: 'var(--platinum)' }}>
                {space.currency} · No expenses recorded yet
              </p>
            </div>
            <div className="progress-ring-wrap" aria-hidden="true">
              <svg className="progress-ring" viewBox="0 0 80 80">
                <defs>
                  <linearGradient id="mercuryRing" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#F2F4F7" />
                    <stop offset="52%" stopColor="#B9C0CA" />
                    <stop offset="100%" stopColor="#454B55" />
                  </linearGradient>
                </defs>
                <circle cx="40" cy="40" r="32" fill="none" stroke="rgba(185,192,202,0.14)" strokeWidth="6.5" />
                <circle
                  cx="40"
                  cy="40"
                  r="32"
                  fill="none"
                  stroke={space.budget_minor > 0 ? 'url(#mercuryRing)' : 'rgba(133,141,155,0.28)'}
                  strokeWidth="6.5"
                  strokeLinecap="round"
                  strokeDasharray="201"
                  strokeDashoffset={space.budget_minor > 0 ? '186' : '201'}
                />
              </svg>
              <span className="progress-ring-label mono">
                {space.budget_minor > 0 ? '0%' : '—'}
              </span>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, paddingTop: 12, borderTop: '1px solid var(--border-chrome)' }}>
            <div className="stat-tile">
              <span>You Owe</span>
              <strong style={{ color: 'var(--ivory)' }}>—</strong>
            </div>
            <div className="stat-tile">
              <span>Owed to You</span>
              <strong style={{ color: 'var(--ivory)' }}>—</strong>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <Link href={`/spaces/${space.id}/settle-up`} className="btn btn-primary" style={{ minHeight: 40, fontSize: 13 }}>
              Settle Up
            </Link>
            <Link href={`/spaces/${space.id}/reports`} className="btn btn-secondary" style={{ minHeight: 40, fontSize: 13 }}>
              View Reports
            </Link>
          </div>
        </article>

        {/* Quick Actions Horizontal Rail */}
        <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <h2 style={{ fontSize: 15, fontWeight: 600 }}>Quick Actions</h2>
          <div className="filter-row">
            <Link href={`/spaces/${space.id}/expenses/new`} className="chip chip-default">
              <PlusCircle size={14} style={{ color: 'var(--crystal-white)' }} aria-hidden="true" />
              <span>Add Expense</span>
            </Link>
            <Link href={`/spaces/${space.id}/expenses/scan`} className="chip chip-default">
              <ScanLine size={14} style={{ color: 'var(--platinum)' }} aria-hidden="true" />
              <span>Scan Receipt</span>
            </Link>
            <Link href={`/spaces/${space.id}/files/upload`} className="chip chip-default">
              <FileUp size={14} style={{ color: 'var(--champagne)' }} aria-hidden="true" />
              <span>Upload File</span>
            </Link>
            <Link href={`/spaces/${space.id}/notes/new`} className="chip chip-default">
              <StickyNote size={14} style={{ color: 'var(--platinum)' }} aria-hidden="true" />
              <span>Add Note</span>
            </Link>
          </div>
        </section>

        {/* Spending by Category */}
        <section className="stitch-card liquid-glass">
          <div className="section-head" style={{ marginBottom: 8 }}>
            <h2 style={{ fontSize: 16 }}>Spending by Category</h2>
            <Link href={`/spaces/${space.id}/budgets`} className="small" style={{ color: 'var(--platinum)', fontWeight: 600 }}>
              Budgets
            </Link>
          </div>
          <p className="muted small">
            No category spending yet. Expense tracking connects in Slice 2.
          </p>
        </section>

        {/* Recent Activity */}
        <section className="stitch-card liquid-glass">
          <div className="section-head" style={{ marginBottom: 8 }}>
            <h2 style={{ fontSize: 16 }}>Recent Activity</h2>
            <Link href={`/spaces/${space.id}/expenses`} className="small" style={{ color: 'var(--platinum)', fontWeight: 600 }}>
              View All
            </Link>
          </div>
          <p className="muted small">
            Activity will populate once expenses, notes, or Google Drive files are added.
          </p>
        </section>
      </main>
    </StitchPage>
  );
}
