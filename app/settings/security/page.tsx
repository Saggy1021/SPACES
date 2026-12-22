import { redirect } from 'next/navigation';
import { loadSessionAndSpaces } from '@/lib/data';
import { createClient } from '@/lib/supabase/server';
import { PreviewBanner, StitchHeader, StitchPage } from '@/components/StitchShell';
import { ProblemView } from '@/components/EntryView';
import { SecuritySettingsClient } from '@/components/SecuritySettingsClient';

export const dynamic = 'force-dynamic';

export default async function SecuritySettingsPage() {
  const session = await loadSessionAndSpaces();
  if (session.status === 'unconfigured' || session.status === 'unauthenticated') redirect('/');
  if (session.status === 'error') return <ProblemView message={session.message} />;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('get_own_lock_status');
  const migrationMissing = Boolean(error && (error.code === '42883' || /does not exist/i.test(error.message)));
  const row = data?.[0];

  return (
    <StitchPage>
      <StitchHeader backHref="/account" title="Security & Lock" />
      <main className="stitch-main">
        {migrationMissing ? (
          <PreviewBanner text="Run supabase/migrations/020_personal_space_lock.sql in Supabase SQL Editor to enable the optional Personal Space PIN/password lock." />
        ) : (
          <SecuritySettingsClient
            userEmail={session.user.email ?? ''}
            initialEnabled={Boolean(row?.enabled)}
            initialMethod={(row?.lock_method === 'password' ? 'password' : 'pin6') as 'pin6' | 'password'}
            initialTimeout={Number(row?.timeout_minutes ?? 5)}
          />
        )}
      </main>
    </StitchPage>
  );
}
