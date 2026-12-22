import { requireSpace } from '@/lib/space-guard';
import { loadSpaceExpensesData } from '@/lib/expenses-data';
import { StitchHeader, StitchPage } from '@/components/StitchShell';
import { SpaceUnavailable } from '@/components/SpaceUnavailable';
import { ProblemView } from '@/components/EntryView';
import { BulkImportClient } from '@/components/BulkImportClient';

export const dynamic = 'force-dynamic';

export default async function BulkImportPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const g = await requireSpace(spaceId);
  if (!g.ok) return g.kind === 'error' ? <ProblemView message={g.message} /> : <SpaceUnavailable personalId={g.personalId} />;
  const { space, userId } = g;
  const { members } = await loadSpaceExpensesData(space.id);
  const canWrite = space.role === 'owner' || space.role === 'admin' || space.role === 'member';

  return (
    <StitchPage>
      <StitchHeader backHref={`/spaces/${space.id}/expenses`} title="Bulk Import" subtitle={space.name} />
      <main className="stitch-main">
        <BulkImportClient
          spaceId={space.id}
          spaceName={space.name}
          spaceKind={space.kind}
          currency={space.currency}
          currentUserId={userId}
          canWrite={canWrite}
          members={members.map(m => ({ id: m.user_id, label: m.label }))}
        />
      </main>
    </StitchPage>
  );
}
