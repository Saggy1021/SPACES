import Link from 'next/link';
import { ArrowRightLeft } from 'lucide-react';
import { requireSpace } from '@/lib/space-guard';
import { PreviewBanner, StitchHeader, StitchPage } from '@/components/StitchShell';
import { SpaceUnavailable } from '@/components/SpaceUnavailable';
import { ProblemView } from '@/components/EntryView';

export const dynamic = 'force-dynamic';

export default async function NewNoteOrEventPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const g = await requireSpace(spaceId);
  if (!g.ok) return g.kind === 'error' ? <ProblemView message={g.message} /> : <SpaceUnavailable personalId={g.personalId} />;
  const { space } = g;

  return (
    <StitchPage>
      <StitchHeader backHref={`/spaces/${space.id}/notes`} title="Add Note or Event" subtitle={space.name} />
      <main className="stitch-main">
        <PreviewBanner text="Saving notes, reminders, and repeat rules arrives in Slice 4." />
        <section className="stitch-card liquid-glass form-card">
          <div className="filter-row">
            {['Note', 'Reminder', 'Event'].map((t, i) => (
              <span key={t} className={`chip ${i === 1 ? 'chip-active' : 'chip-default'}`}>{t}</span>
            ))}
          </div>
          <label className="field">
            <span>Title</span>
            <input type="text" placeholder="e.g. Lease renewal checklist" disabled />
          </label>
          <label className="field">
            <span>Date &amp; time (optional)</span>
            <input type="text" placeholder="Asia/Kolkata" disabled />
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <Link href={`/spaces/${space.id}/transfer`} className="btn btn-secondary">
              <ArrowRightLeft size={14} aria-hidden="true" /> Copy / Move
            </Link>
            <button type="button" className="btn btn-primary" disabled>Save (Slice 4)</button>
          </div>
        </section>
      </main>
    </StitchPage>
  );
}
