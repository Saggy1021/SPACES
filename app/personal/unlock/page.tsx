import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { loadSessionAndSpaces } from '@/lib/data';
import { createClient } from '@/lib/supabase/server';
import { StitchPage } from '@/components/StitchShell';
import { ProblemView } from '@/components/EntryView';
import { PersonalUnlockClient } from '@/components/PersonalUnlockClient';

export const dynamic = 'force-dynamic';

export default async function PersonalUnlockPage() {
  const session = await loadSessionAndSpaces();
  if (session.status === 'unconfigured' || session.status === 'unauthenticated') redirect('/');
  if (session.status === 'error') return <ProblemView message={session.message} />;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('get_own_lock_status');
  if (error) return <ProblemView message="Could not verify Personal Space lock status. Please try again." />;
  const row = data?.[0];
  const enabled = Boolean(row?.enabled);
  const lockMethod = (row?.lock_method === 'password' ? 'password' : 'pin6') as 'pin6' | 'password';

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

        <main style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', margin: 'auto 0', width: '100%' }}>
          <PersonalUnlockClient
            personalId={session.personal.id}
            enabled={enabled}
            lockMethod={lockMethod}
          />
        </main>

        <footer style={{ textAlign: 'center' }}>
          <Link href="/settings/security" className="muted small">
            Manage lock settings
          </Link>
        </footer>
      </div>
    </StitchPage>
  );
}
