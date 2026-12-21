'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Box, LockKeyhole, ShieldCheck, UserCircle2, X } from 'lucide-react';
import { signIn, signOut } from '@/app/actions';
import { MotionBackground, ParticleOrb } from './MotionCanvas';

export function EntryView({ setup, error }: { setup?: boolean; error?: boolean }) {
  const [infoModal, setInfoModal] = useState<'privacy' | 'terms' | null>(null);

  return (
    <>
      <MotionBackground enabled />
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
          <ParticleOrb />

          <div className="entry-copy">
            <h1>Your life, organized in private &amp; shared rooms.</h1>
            <p className="muted">
              Split expenses, track renewals, manage notes, and organize files in isolated rooms.
            </p>
          </div>

          <div className="liquid-glass entry-privacy">
            <ShieldCheck size={20} aria-hidden="true" />
            <div>
              <h2>Zero-leak space isolation</h2>
              <p className="muted small">
                Your Personal Space is permanently private. Inviting someone to a shared room never exposes your other spaces.
              </p>
            </div>
          </div>
        </main>

        <footer className="entry-footer">
          {setup ? (
            <div className="notice" role="status">
              <strong>Connect your database</strong>
              <p>
                Add your Supabase URL, publishable key and <code>APP_URL</code> to <code>.env.local</code>, then restart the server.
              </p>
            </div>
          ) : (
            <form action={signIn}>
              <button type="submit" className="btn btn-primary btn-full" style={{ minHeight: 50 }}>
                <UserCircle2 size={20} aria-hidden="true" />
                <span>Continue with Google</span>
              </button>
            </form>
          )}

          {error && (
            <p className="error-box" role="alert">
              Sign-in did not finish. Check your connection or OAuth settings, then try again.
            </p>
          )}

          <div style={{ display: 'flex', justifyContent: 'center', gap: 14, fontSize: 12.5 }} className="muted">
            <button type="button" onClick={() => setInfoModal('privacy')} className="muted">
              Privacy
            </button>
            <span aria-hidden="true">·</span>
            <button type="button" onClick={() => setInfoModal('terms')} className="muted">
              Terms
            </button>
          </div>
        </footer>
      </div>

      {infoModal && (
        <div
          className="quick-sheet-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setInfoModal(null)}
        >
          <div className="quick-sheet liquid-glass" onClick={e => e.stopPropagation()}>
            <div className="quick-sheet-head">
              <strong>{infoModal === 'privacy' ? 'Privacy summary' : 'Usage notes'}</strong>
              <button type="button" className="stitch-icon-btn sm" aria-label="Close" onClick={() => setInfoModal(null)}>
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            <p className="muted small" style={{ lineHeight: 1.55 }}>
              {infoModal === 'privacy'
                ? 'Google sign-in requests identity (email and profile) only. Google Drive is separate and not connected yet. Your Personal Space is restricted to your account by PostgreSQL row-level security. Spaces does not cache private data offline.'
                : 'Spaces is under active development. Do not rely on unimplemented features (expenses, Drive storage, invitations, or optional vault lock) until their respective backend slices are verified.'}
            </p>
          </div>
        </div>
      )}
    </>
  );
}

export function ProblemView({ message }: { message: string }) {
  return (
    <>
      <MotionBackground enabled />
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
              <LockKeyhole size={24} aria-hidden="true" />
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
    </>
  );
}
