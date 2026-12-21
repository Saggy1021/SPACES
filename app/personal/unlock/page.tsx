import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowLeft, Delete, Fingerprint, LockKeyhole } from 'lucide-react';
import { loadSessionAndSpaces } from '@/lib/data';
import { StitchPage } from '@/components/StitchShell';
import { ProblemView } from '@/components/EntryView';

export const dynamic = 'force-dynamic';

export default async function PersonalUnlockPage() {
  const session = await loadSessionAndSpaces();
  if (session.status === 'unconfigured' || session.status === 'unauthenticated') redirect('/');
  if (session.status === 'error') return <ProblemView message={session.message} />;

  return (
    <StitchPage>
      <img
        src="/rooms/room-vault.jpg"
        alt=""
        style={{
          position: 'fixed',
          inset: 0,
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          opacity: 0.24,
          pointerEvents: 'none',
          zIndex: 0,
        }}
      />
      <div style={{ position: 'relative', zIndex: 1, minHeight: '100dvh', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: '20px 16px 28px' }}>
        <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <Link href="/" className="chip chip-default">
            <ArrowLeft size={14} aria-hidden="true" />
            <span>All Spaces</span>
          </Link>
          <span className="badge badge-champagne">Private Only</span>
        </header>

        <main style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 22, margin: 'auto 0', textAlign: 'center' }}>
          <div className="empty-icon" style={{ width: 62, height: 62 }}>
            <LockKeyhole size={26} aria-hidden="true" />
          </div>

          <div>
            <h1 style={{ fontSize: 23 }}>Personal Space Lock</h1>
            <p className="muted small" style={{ maxWidth: 300, marginTop: 6 }}>
              Design preview only. Optional PIN/biometric reauthentication is disabled until approved with server-side verification.
            </p>
          </div>

          <div className="pin-dots" aria-hidden="true">
            <span className="pin-dot" />
            <span className="pin-dot" />
            <span className="pin-dot" />
            <span className="pin-dot" />
          </div>

          <div className="pin-keypad" aria-label="Disabled PIN keypad preview">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(n => (
              <button key={n} type="button" className="pin-key" disabled>{n}</button>
            ))}
            <button type="button" className="pin-key" disabled aria-label="Biometric unavailable">
              <Fingerprint size={20} aria-hidden="true" />
            </button>
            <button type="button" className="pin-key" disabled>0</button>
            <button type="button" className="pin-key" disabled aria-label="Backspace unavailable">
              <Delete size={18} aria-hidden="true" />
            </button>
          </div>
        </main>

        <footer>
          <Link href={`/spaces/${session.personal.id}`} className="btn btn-primary btn-full">
            Open via Account Session
          </Link>
        </footer>
      </div>
    </StitchPage>
  );
}
