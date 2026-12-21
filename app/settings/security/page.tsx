import Link from 'next/link';
import { redirect } from 'next/navigation';
import { LockKeyhole, ShieldCheck } from 'lucide-react';
import { loadSessionAndSpaces } from '@/lib/data';
import { PreviewBanner, StitchHeader, StitchPage } from '@/components/StitchShell';
import { ProblemView } from '@/components/EntryView';

export const dynamic = 'force-dynamic';

export default async function SecuritySettingsPage() {
  const session = await loadSessionAndSpaces();
  if (session.status === 'unconfigured' || session.status === 'unauthenticated') redirect('/');
  if (session.status === 'error') return <ProblemView message={session.message} />;

  return (
    <StitchPage>
      <StitchHeader backHref="/account" title="Security & Lock" />
      <main className="stitch-main">
        <PreviewBanner text="Optional PIN/biometric reauthentication is disabled until a server-verified security slice is approved. Your Personal Space is already protected by PostgreSQL RLS." />

        <section className="stitch-card liquid-glass" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div className="stitch-row-icon"><LockKeyhole size={17} aria-hidden="true" /></div>
            <div>
              <h2 style={{ fontSize: 15.5 }}>Personal Space Vault Lock</h2>
              <p className="muted small">Account-only isolation active · Optional extra PIN not enabled</p>
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <Link href="/personal/unlock" className="btn btn-secondary" style={{ minHeight: 40, fontSize: 12.5 }}>
              Preview Lock UI
            </Link>
            <button type="button" className="btn btn-secondary" disabled style={{ minHeight: 40, fontSize: 12.5 }}>
              Change PIN
            </button>
          </div>
        </section>

        <section className="stitch-card liquid-glass" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h2 style={{ fontSize: 15.5 }}>Active Sessions</h2>
          <div className="stitch-row">
            <div className="stitch-row-left">
              <div className="stitch-row-icon"><ShieldCheck size={17} aria-hidden="true" /></div>
              <div>
                <p style={{ fontSize: 13.5, fontWeight: 600 }}>Current browser session</p>
                <p className="muted small">{session.user.email}</p>
              </div>
            </div>
            <span className="badge badge-champagne">Active</span>
          </div>
        </section>
      </main>
    </StitchPage>
  );
}
