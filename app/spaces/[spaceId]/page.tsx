import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { canAccessSpace } from '@/lib/personal-access';
import {
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  FileUp,
  LockKeyhole,
  PlusCircle,
  Receipt,
  ScanLine,
  Settings,
  StickyNote,
  Users,
} from 'lucide-react';
import { loadSessionAndSpaces } from '@/lib/data';
import { loadSpaceExpensesData } from '@/lib/expenses-data';
import { computeBalances, SETTLEMENT_TOLERANCE_MINOR } from '@/lib/expenses';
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
  if (space.kind === 'personal' && !await canAccessSpace(await createClient(), space.id)) redirect('/personal/unlock');
  const canEdit = space.role === 'owner' || space.role === 'admin';
  const now = new Date();
  const monthPrefix = new Intl.DateTimeFormat('en-CA', {
    timeZone: space.timezone || 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
  }).format(now).slice(0, 7);
  const monthLabel = new Intl.DateTimeFormat('en-IN', {
    month: 'long',
    year: 'numeric',
    timeZone: space.timezone || 'Asia/Kolkata',
  }).format(now);

  const { expenses, splits, members } = await loadSpaceExpensesData(space.id);
  const labelMap = new Map(members.map(m => [m.user_id, m.label]));

  const monthlySpending = expenses.filter(e => e.kind === 'expense' && e.spent_on.startsWith(monthPrefix));
  const spentMinor = monthlySpending.reduce((s, e) => s + e.amount_minor, 0);
  const hasBudget = space.budget_minor > 0;
  const pct = hasBudget ? Math.min(100, Math.round((spentMinor / space.budget_minor) * 100)) : 0;
  const dashOffset = hasBudget ? Math.round(201 * (1 - pct / 100)) : 201;

  const balances = computeBalances(expenses, splits);
  const myNet = balances.get(session.user.id) || 0;
  const youOwe = myNet < -SETTLEMENT_TOLERANCE_MINOR ? -myNet : 0;
  const owedToYou = myNet > SETTLEMENT_TOLERANCE_MINOR ? myNet : 0;

  const byCategory = new Map<string, number>();
  for (const e of monthlySpending) {
    byCategory.set(e.category, (byCategory.get(e.category) || 0) + e.amount_minor);
  }
  const topCategories = [...byCategory.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);

  return (
    <StitchPage
      withDock
      dockActive="room"
      roomHref={`/spaces/${space.id}`}
      quickSpaceId={space.id}
    >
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
        {/* Month Selector & Liquid Progress Ring Card */}
        <article className="stitch-card liquid-glass" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span className="stitch-icon-btn sm" aria-hidden="true"><ChevronLeft size={15} /></span>
            <span style={{ fontSize: 14, fontWeight: 600 }}>{monthLabel}</span>
            <span className="stitch-icon-btn sm" aria-hidden="true"><ChevronRight size={15} /></span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14 }}>
            <div>
              <p className="muted small">Total Monthly Spending</p>
              <p className="mono" style={{ fontSize: 25, fontWeight: 600, color: 'var(--crystal-white)', margin: '3px 0' }}>
                {money(spentMinor, space.currency)}
              </p>
              <p className="small" style={{ color: hasBudget && spentMinor > space.budget_minor ? 'var(--error)' : 'var(--platinum)' }}>
                {hasBudget
                  ? spentMinor <= space.budget_minor
                    ? `${money(space.budget_minor - spentMinor, space.currency)} remaining of ${money(space.budget_minor, space.currency)}`
                    : `${money(spentMinor - space.budget_minor, space.currency)} over ${money(space.budget_minor, space.currency)}`
                  : `${space.currency} · No budget set`}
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
                  stroke={hasBudget ? 'url(#mercuryRing)' : 'rgba(133,141,155,0.28)'}
                  strokeWidth="6.5"
                  strokeLinecap="round"
                  strokeDasharray="201"
                  strokeDashoffset={String(dashOffset)}
                />
              </svg>
              <span className="progress-ring-label mono">
                {hasBudget ? `${pct}%` : '—'}
              </span>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, paddingTop: 12, borderTop: '1px solid var(--border-chrome)' }}>
            <div className="stat-tile">
              <span>You Owe</span>
              <strong style={{ color: youOwe > 0 ? 'var(--error)' : 'var(--crystal-white)' }}>
                {youOwe > 0 ? money(youOwe, space.currency) : money(0, space.currency)}
              </strong>
            </div>
            <div className="stat-tile">
              <span>Owed to You</span>
              <strong style={{ color: owedToYou > 0 ? 'var(--success)' : 'var(--crystal-white)' }}>
                {owedToYou > 0 ? money(owedToYou, space.currency) : money(0, space.currency)}
              </strong>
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
          <div className="section-head" style={{ marginBottom: 10 }}>
            <h2 style={{ fontSize: 16 }}>Spending by Category</h2>
            <Link href={`/spaces/${space.id}/budgets`} className="small" style={{ color: 'var(--platinum)', fontWeight: 600 }}>
              Budgets
            </Link>
          </div>
          {topCategories.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {topCategories.map(([cat, amt]) => {
                const cp = spentMinor > 0 ? Math.min(100, Math.round((amt / spentMinor) * 100)) : 0;
                return (
                  <div key={cat}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5 }}>
                      <span>{cat}</span>
                      <span className="mono muted">{money(amt, space.currency)}</span>
                    </div>
                    <div style={{ height: 5, borderRadius: 99, background: 'rgba(185,192,202,0.14)', marginTop: 4, overflow: 'hidden' }}>
                      <div style={{ height: '100%', width: `${cp}%`, background: 'var(--mat-platinum-metal)' }} />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="muted small">No category spending recorded this month.</p>
          )}
        </section>

        {/* Recent Activity */}
        <section className="stitch-card liquid-glass">
          <div className="section-head" style={{ marginBottom: 8 }}>
            <h2 style={{ fontSize: 16 }}>Recent Activity</h2>
            <Link href={`/spaces/${space.id}/expenses`} className="small" style={{ color: 'var(--platinum)', fontWeight: 600 }}>
              View All
            </Link>
          </div>
          {expenses.length > 0 ? (
            <div className="stitch-row-list">
              {expenses.slice(0, 4).map(exp => (
                <Link key={exp.id} href={`/spaces/${space.id}/expenses/${exp.id}/edit`} className="stitch-row">
                  <div className="stitch-row-left">
                    <div className="stitch-row-icon" aria-hidden="true"><Receipt size={15} /></div>
                    <div>
                      <p style={{ fontSize: 13.5, fontWeight: 600 }}>{exp.title}</p>
                      <p className="muted small">{exp.spent_on} · {labelMap.get(exp.paid_by) || 'Member'}</p>
                    </div>
                  </div>
                  <span className="mono" style={{ fontSize: 13.5, fontWeight: 600, color: exp.kind === 'settlement' ? 'var(--success)' : 'var(--crystal-white)' }}>
                    {money(exp.amount_minor, exp.currency)}
                  </span>
                </Link>
              ))}
            </div>
          ) : (
            <p className="muted small">No expenses recorded in {space.name} yet.</p>
          )}
        </section>
      </main>
    </StitchPage>
  );
}
