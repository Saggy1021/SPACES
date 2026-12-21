import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { loadSessionAndSpaces } from '@/lib/data';
import { DEFAULT_PREFS, type NotificationPreferences } from '@/lib/notifications';
import { NotificationSettingsClient } from '@/components/NotificationSettingsClient';
import { PreviewBanner, StitchHeader, StitchPage } from '@/components/StitchShell';
import { ProblemView } from '@/components/EntryView';

export const dynamic = 'force-dynamic';

export default async function AppSettingsPage() {
  const session = await loadSessionAndSpaces();
  if (session.status === 'unconfigured' || session.status === 'unauthenticated') redirect('/');
  if (session.status === 'error') return <ProblemView message={session.message} />;

  let prefs: NotificationPreferences = DEFAULT_PREFS;
  let migrationMissing = false;
  try {
    const client = await createClient();
    const { data, error } = await client
      .from('notification_preferences')
      .select('*')
      .eq('user_id', session.user.id)
      .maybeSingle();
    if (error && (error.code === '42P01' || error.code === 'PGRST205')) migrationMissing = true;
    else if (data) prefs = data as NotificationPreferences;
  } catch {
    migrationMissing = true;
  }

  return (
    <StitchPage>
      <StitchHeader backHref="/account" title="App Settings" />
      <main className="stitch-main">
        {migrationMissing && (
          <PreviewBanner text="Run supabase/migrations/006_notifications.sql in Supabase SQL Editor to persist notification preferences." />
        )}
        <NotificationSettingsClient
          initial={prefs}
          migrationMissing={migrationMissing}
          personalSpaceId={session.personal.id}
          vapidPublicKey={process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || ''}
        />
      </main>
    </StitchPage>
  );
}
