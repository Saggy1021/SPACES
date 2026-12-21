import { HandCoins } from 'lucide-react';
import { requireSpace } from '@/lib/space-guard';
import { PreviewBanner, StitchHeader, StitchPage } from '@/components/StitchShell';
import { SpaceUnavailable } from '@/components/SpaceUnavailable';
import { ProblemView } from '@/components/EntryView';

export const dynamic = 'force-dynamic';

export default async function SettleUpPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const g = await requireSpace(spaceId);
  if (!g.ok) return g.kind === 'error' ? <ProblemView message={g.message} /> : <SpaceUnavailable personalId={g.personalId} />;
  const { space } = g;

  return (
    <StitchPage>
      <StitchHeader backHref={`/spaces/${space.id}`} title="Balances & Settle Up" subtitle={space.name} />
      <main className="stitch-main">
        <PreviewBanner text="Real balance calculation and settlement recording arrive in Slice 2." />
        <section className="stitch-card liquid-glass empty-state">
          <div className="empty-icon"><HandCoins size={22} aria-hidden="true" /></div>
          <h2>Nothing to settle yet</h2>
          <p>Suggested settlements and payment history for {space.name} will appear once shared expenses exist.</p>
          <button type="button" className="btn btn-primary" disabled>Record Payment (Slice 2)</button>
        </section>
      </main>
    </StitchPage>
  );
}
