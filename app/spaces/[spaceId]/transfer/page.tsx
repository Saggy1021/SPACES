import { ArrowRightLeft, LockKeyhole } from 'lucide-react';
import { requireSpace } from '@/lib/space-guard';
import { PreviewBanner, StitchHeader, StitchPage } from '@/components/StitchShell';
import { SpaceUnavailable } from '@/components/SpaceUnavailable';
import { ProblemView } from '@/components/EntryView';

export const dynamic = 'force-dynamic';

export default async function CopyMovePage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const g = await requireSpace(spaceId);
  if (!g.ok) return g.kind === 'error' ? <ProblemView message={g.message} /> : <SpaceUnavailable personalId={g.personalId} />;
  const { space, spaces } = g;

  const destinations = spaces.filter(s => s.id !== space.id && (s.role === 'owner' || s.role === 'admin' || s.role === 'member'));

  return (
    <StitchPage>
      <StitchHeader backHref={`/spaces/${space.id}`} title="Copy / Move Item" subtitle={`From ${space.name}`} />
      <main className="stitch-main">
        <PreviewBanner text="Safe independent Copy (default) and Move workflows roll out per module starting in Slice 2 (Expenses), Slice 3 (Files), and Slice 4 (Notes)." />

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <span className="chip chip-active" style={{ justifyContent: 'center' }}>Copy to Space (Default)</span>
          <span className="chip chip-default" style={{ justifyContent: 'center' }}>Move to Space</span>
        </div>

        <section className="stitch-card liquid-glass">
          <h2 style={{ fontSize: 15.5, marginBottom: 10 }}>Select Destination Space</h2>
          {destinations.length > 0 ? (
            <div className="stitch-row-list">
              {destinations.map(dest => (
                <div key={dest.id} className="stitch-row">
                  <div className="stitch-row-left">
                    <div className="stitch-row-icon">
                      {dest.kind === 'personal' ? <LockKeyhole size={15} /> : <ArrowRightLeft size={15} />}
                    </div>
                    <div>
                      <p style={{ fontWeight: 600, fontSize: 13.5 }}>{dest.name}</p>
                      <p className="muted small">{dest.kind === 'personal' ? 'Private Vault' : `Shared · ${dest.currency}`}</p>
                    </div>
                  </div>
                  <span className="badge badge-muted">Preview</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="muted small">Create another space first to transfer items between rooms.</p>
          )}
        </section>

        <section className="stitch-card liquid-glass">
          <h3 style={{ fontSize: 14.5, marginBottom: 6 }}>Privacy Confirmation</h3>
          <p className="muted small">
            By default, Copy leaves the original private and keeps attachments turned off until you explicitly confirm sharing with destination members.
          </p>
        </section>

        <button type="button" className="btn btn-primary btn-full" disabled>
          Confirm Copy (Enabled in Slice 2+)
        </button>
      </main>
    </StitchPage>
  );
}
