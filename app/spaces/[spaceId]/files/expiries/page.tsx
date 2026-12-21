import { CalendarClock } from 'lucide-react';
import { requireSpace } from '@/lib/space-guard';
import { PreviewBanner, StitchHeader, StitchPage } from '@/components/StitchShell';
import { SpaceUnavailable } from '@/components/SpaceUnavailable';
import { ProblemView } from '@/components/EntryView';

export const dynamic = 'force-dynamic';

export default async function ExpiryTrackerPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const g = await requireSpace(spaceId);
  if (!g.ok) return g.kind === 'error' ? <ProblemView message={g.message} /> : <SpaceUnavailable personalId={g.personalId} />;
  const { space } = g;

  return (
    <StitchPage>
      <StitchHeader backHref={`/spaces/${space.id}/files`} title="Expiry Tracker" subtitle={space.name} />
      <main className="stitch-main">
        <PreviewBanner text="Passport, insurance, and warranty expiry reminders arrive in Slice 12." />
        <section className="stitch-card liquid-glass empty-state">
          <div className="empty-icon"><CalendarClock size={22} aria-hidden="true" /></div>
          <h2>No expiring documents</h2>
          <p>Renewal alerts for {space.name} will appear once document expiry tracking is active.</p>
        </section>
      </main>
    </StitchPage>
  );
}
