import { requireSpace } from '@/lib/space-guard';
import { createClient } from '@/lib/supabase/server';
import { PreviewBanner, StitchHeader, StitchPage } from '@/components/StitchShell';
import { SpaceUnavailable } from '@/components/SpaceUnavailable';
import { ProblemView } from '@/components/EntryView';
import { ExpiryTrackerClient, type ExpiryDoc } from '@/components/ExpiryTrackerClient';

export const dynamic = 'force-dynamic';

export default async function ExpiryTrackerPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const g = await requireSpace(spaceId);
  if (!g.ok) return g.kind === 'error' ? <ProblemView message={g.message} /> : <SpaceUnavailable personalId={g.personalId} />;
  const { space } = g;
  const canWrite = space.role === 'owner' || space.role === 'admin' || space.role === 'member';

  const supabase = await createClient();
  const [docsRes, filesRes] = await Promise.all([
    supabase
      .from('document_expiries')
      .select('id, title, doc_type, provider, expiry_date, renewal_cost_minor, status, reminder_offsets, file_id')
      .eq('space_id', space.id)
      .order('expiry_date', { ascending: true }),
    supabase
      .from('files')
      .select('id, name')
      .eq('space_id', space.id)
      .order('created_at', { ascending: false })
      .limit(50),
  ]);

  const migrationMissing = Boolean(docsRes.error && (docsRes.error.code === '42P01' || docsRes.error.code === 'PGRST205'));

  const docs: ExpiryDoc[] = (docsRes.data ?? []).map((r: Record<string, unknown>) => ({
    id: String(r.id),
    title: String(r.title),
    doc_type: String(r.doc_type ?? 'Custom'),
    provider: String(r.provider ?? ''),
    expiry_date: String(r.expiry_date),
    renewal_cost_minor: r.renewal_cost_minor === null ? null : Number(r.renewal_cost_minor),
    status: r.status as 'active' | 'archived',
    reminder_offsets: Array.isArray(r.reminder_offsets) ? r.reminder_offsets.map(Number) : [30, 7, 1, 0],
    file_id: r.file_id ? String(r.file_id) : null,
  }));

  const files = (filesRes.data ?? []).map((f: Record<string, unknown>) => ({
    id: String(f.id),
    name: String(f.name),
  }));

  return (
    <StitchPage>
      <StitchHeader backHref={`/spaces/${space.id}/files`} title="Expiry Tracker" subtitle={space.name} />
      <main className="stitch-main">
        {migrationMissing ? (
          <PreviewBanner text="Run supabase/migrations/019_document_expiry_tracking.sql in Supabase SQL Editor to enable document expiry tracking." />
        ) : (
          <ExpiryTrackerClient
            spaceId={space.id}
            currency={space.currency}
            canWrite={canWrite}
            docs={docs}
            files={files}
          />
        )}
      </main>
    </StitchPage>
  );
}
