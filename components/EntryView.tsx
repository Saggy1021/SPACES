import Link from 'next/link';
import { ArrowRight, Box, ShieldCheck, UserCircle2 } from 'lucide-react';
import { signIn, signOut } from '@/app/actions';
import { ParticleOrb } from './MotionCanvas';

export function EntryView({ setup, error }: { setup?: boolean; error?: boolean }) {
  return (
    <div className="entry-shell">
      <header className="entry-header">
        <Link href="/" className="brand" aria-label="Spaces home">
          <span className="brand-mark" aria-hidden="true">
            <Box size={18} />
          </span>
          <span>Spaces</span>
        </Link>
        <span className="badge badge-primary mono">v0.1 · Slice 1</span>
      </header>

      <main className="entry-main">
        <ParticleOrb />

        <div className="entry-copy">
          <h1>Your life, organised in private &amp; shared rooms.</h1>
          <p className="muted">
            Keep your personal life private. Share only the spaces you choose with family or colleagues.
          </p>
        </div>

        <div className="liquid-glass entry-privacy">
          <ShieldCheck size={20} aria-hidden="true" />
          <div>
            <h2>Zero-leak space isolation</h2>
            <p className="muted small">
              Your Personal Space is created automatically for your account and is permanently private.
              Invitations to other spaces never expose it.
            </p>
          </div>
        </div>
      </main>

      <footer className="entry-footer">
        {setup ? (
          <div className="notice" role="status">
            <strong>Connect your database</strong>
            <p>
              Follow the project README to add your Supabase URL, publishable key and APP_URL in{' '}
              <code>.env.local</code>, then restart the server. This is not a demo account.
            </p>
          </div>
        ) : (
          <form action={signIn}>
            <button type="submit" className="btn btn-primary btn-full" style={{ minHeight: 50 }}>
              <UserCircle2 size={20} aria-hidden="true" />
              <span>Continue with Google</span>
              <ArrowRight size={18} aria-hidden="true" />
            </button>
          </form>
        )}

        {error && (
          <p className="error-box" role="alert">
            Sign-in did not finish. Check your connection or Google OAuth settings, then try again.
          </p>
        )}

        <p className="entry-note">
          Google sign-in requests identity only. Google Drive access is separate and added in a later slice.
        </p>
      </footer>
    </div>
  );
}

export function ProblemView({ message }: { message: string }) {
  return (
    <div className="entry-shell">
      <header className="entry-header">
        <Link href="/" className="brand" aria-label="Spaces home">
          <span className="brand-mark" aria-hidden="true">
            <Box size={18} />
          </span>
          <span>Spaces</span>
        </Link>
      </header>

      <main className="entry-main">
        <div className="liquid-glass glass-card empty-state" style={{ width: '100%' }}>
          <div className="empty-icon">
            <ShieldCheck size={24} aria-hidden="true" />
          </div>
          <h1>Unable to load Spaces</h1>
          <p>{message}</p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center', marginTop: 6 }}>
            <Link href="/" className="btn btn-primary">Try again</Link>
            <form action={signOut}>
              <button type="submit" className="btn btn-secondary">Sign out</button>
            </form>
          </div>
        </div>
      </main>
    </div>
  );
}
