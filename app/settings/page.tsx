import { redirect } from 'next/navigation';
import { loadSessionAndSpaces } from '@/lib/data';
import { PreviewBanner, StitchHeader, StitchPage } from '@/components/StitchShell';
import { ProblemView } from '@/components/EntryView';

export const dynamic = 'force-dynamic';

export default async function AppSettingsPage() {
  const session = await loadSessionAndSpaces();
  if (session.status === 'unconfigured' || session.status === 'unauthenticated') redirect('/');
  if (session.status === 'error') return <ProblemView message={session.message} />;

  return (
    <StitchPage>
      <StitchHeader backHref="/account" title="App Settings" />
      <main className="stitch-main">
        <PreviewBanner text="Background notification delivery and persistent preference syncing arrive in Slice 5." />

        <section className="stitch-card liquid-glass">
          <h2 style={{ fontSize: 15.5, marginBottom: 8 }}>Notification Preferences</h2>
          <div className="stitch-row-list">
            {['Expense & settlement alerts', 'Due reminders & events', 'Document expiry warnings', 'Space invitations'].map(label => (
              <div key={label} className="stitch-row">
                <span style={{ fontSize: 13.5 }}>{label}</span>
                <span className="badge badge-muted">Slice 5</span>
              </div>
            ))}
          </div>
        </section>

        <section className="stitch-card liquid-glass">
          <h2 style={{ fontSize: 15.5, marginBottom: 8 }}>Spatial 3D &amp; Motion</h2>
          <div className="stitch-row-list">
            <div className="stitch-row">
              <div>
                <p style={{ fontSize: 13.5, fontWeight: 600 }}>Reduced Motion Support</p>
                <p className="muted small">Follows your device accessibility preference automatically.</p>
              </div>
              <span className="badge badge-platinum">Active</span>
            </div>
            <div className="stitch-row">
              <div>
                <p style={{ fontSize: 13.5, fontWeight: 600 }}>Default Currency &amp; Timezone</p>
                <p className="muted small">New spaces default to INR and Asia/Kolkata.</p>
              </div>
              <span className="badge badge-champagne mono">INR</span>
            </div>
          </div>
        </section>
      </main>
    </StitchPage>
  );
}
