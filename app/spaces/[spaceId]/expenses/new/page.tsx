import Link from 'next/link';
import { ArrowRightLeft, ScanLine } from 'lucide-react';
import { requireSpace } from '@/lib/space-guard';
import { PreviewBanner, StitchHeader, StitchPage } from '@/components/StitchShell';
import { SpaceUnavailable } from '@/components/SpaceUnavailable';
import { ProblemView } from '@/components/EntryView';

export const dynamic = 'force-dynamic';

export default async function NewExpensePage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const g = await requireSpace(spaceId);
  if (!g.ok) return g.kind === 'error' ? <ProblemView message={g.message} /> : <SpaceUnavailable personalId={g.personalId} />;
  const { space } = g;

  return (
    <StitchPage>
      <StitchHeader
        backHref={`/spaces/${space.id}/expenses`}
        title="Add Expense"
        subtitle={space.name}
        right={
          <Link href={`/spaces/${space.id}/expenses/scan`} className="chip chip-default" style={{ minHeight: 34, padding: '4px 10px' }}>
            <ScanLine size={13} aria-hidden="true" /> Scan AI
          </Link>
        }
      />

      <main className="stitch-main">
        <PreviewBanner text="Expense saving is disabled until Slice 2 atomic database accounting is added." />

        <section className="stitch-card liquid-glass form-card">
          <label className="field">
            <span>Amount ({space.currency})</span>
            <input type="text" placeholder="0.00" className="mono" disabled />
          </label>
          <label className="field">
            <span>Title / Merchant</span>
            <input type="text" placeholder="e.g. Groceries, Electricity" disabled />
          </label>
          <fieldset>
            <legend>Split Mode</legend>
            <div className="filter-row">
              {['Only me', 'Equal', 'Exact', '%'].map((m, i) => (
                <span key={m} className={`chip ${i === 1 ? 'chip-active' : 'chip-default'}`}>{m}</span>
              ))}
            </div>
          </fieldset>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <Link href={`/spaces/${space.id}/transfer`} className="btn btn-secondary">
              <ArrowRightLeft size={14} aria-hidden="true" /> Copy / Move
            </Link>
            <button type="button" className="btn btn-primary" disabled>Save Expense</button>
          </div>
        </section>
      </main>
    </StitchPage>
  );
}
