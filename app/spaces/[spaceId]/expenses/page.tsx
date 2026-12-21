import Link from 'next/link';
import { Plus, Receipt, RefreshCw, ScanLine, Upload } from 'lucide-react';
import { requireSpace } from '@/lib/space-guard';
import { PreviewBanner, StitchHeader, StitchPage } from '@/components/StitchShell';
import { SpaceTabs } from '@/components/SpaceTabs';
import { SpaceUnavailable } from '@/components/SpaceUnavailable';
import { ProblemView } from '@/components/EntryView';

export const dynamic = 'force-dynamic';

export default async function ExpensesPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const g = await requireSpace(spaceId);
  if (!g.ok) return g.kind === 'error' ? <ProblemView message={g.message} /> : <SpaceUnavailable personalId={g.personalId} />;
  const { space } = g;

  return (
    <StitchPage withDock dockActive="room" roomHref={`/spaces/${space.id}`} quickSpaceId={space.id}>
      <header className="stitch-header liquid-glass">
        <StitchHeader
          backHref={`/spaces/${space.id}`}
          title={`${space.name} Expenses`}
          subtitle={`${space.currency} ledger`}
          right={
            <Link href={`/spaces/${space.id}/expenses/recurring`} className="stitch-icon-btn" aria-label="Recurring Expenses">
              <RefreshCw size={16} aria-hidden="true" />
            </Link>
          }
        />
        <SpaceTabs spaceId={space.id} active="expenses" />
      </header>

      <main className="stitch-main">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
          <Link href={`/spaces/${space.id}/expenses/new`} className="btn btn-primary" style={{ padding: '8px 10px', fontSize: 12 }}>
            <Plus size={14} aria-hidden="true" /> Add
          </Link>
          <Link href={`/spaces/${space.id}/expenses/scan`} className="btn btn-secondary" style={{ padding: '8px 10px', fontSize: 12 }}>
            <ScanLine size={14} aria-hidden="true" /> Scan
          </Link>
          <Link href={`/spaces/${space.id}/expenses/import`} className="btn btn-secondary" style={{ padding: '8px 10px', fontSize: 12 }}>
            <Upload size={14} aria-hidden="true" /> Import
          </Link>
        </div>

        <div className="filter-row">
          {['This Month', 'Category', 'Paid By', 'Sort'].map((f, i) => (
            <span key={f} className={`chip ${i === 0 ? 'chip-active' : 'chip-default'}`}>{f}</span>
          ))}
        </div>

        <PreviewBanner text="Expense storage, equal splits, balances and CSV export are scheduled for Slice 2." />

        <section className="stitch-card liquid-glass empty-state">
          <div className="empty-icon"><Receipt size={22} aria-hidden="true" /></div>
          <h2>No expenses yet</h2>
          <p>Recorded expenses and split calculations for {space.name} will appear here once Slice 2 is enabled.</p>
          <Link href={`/spaces/${space.id}/settle-up`} className="btn btn-secondary">View Settle Up</Link>
        </section>
      </main>
    </StitchPage>
  );
}
