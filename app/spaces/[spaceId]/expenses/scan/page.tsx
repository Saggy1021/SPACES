import { requireSpace } from '@/lib/space-guard';
import { loadSpaceExpensesData } from '@/lib/expenses-data';
import { StitchHeader, StitchPage } from '@/components/StitchShell';
import { SpaceUnavailable } from '@/components/SpaceUnavailable';
import { ProblemView } from '@/components/EntryView';
import { ReceiptScannerClient } from '@/components/ReceiptScannerClient';

export const dynamic = 'force-dynamic';

export default async function ReceiptScannerPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const g = await requireSpace(spaceId);
  if (!g.ok) return g.kind === 'error' ? <ProblemView message={g.message} /> : <SpaceUnavailable personalId={g.personalId} />;

  const { space, userId } = g;
  const { members } = await loadSpaceExpensesData(space.id);
  const canWrite = space.role === 'owner' || space.role === 'admin' || space.role === 'member';

  return (
    <StitchPage>
      <StitchHeader backHref={`/spaces/${space.id}/expenses`} title="Receipt Scanner" subtitle={space.name} />
      <main className="stitch-main">
        <ReceiptScannerClient
          spaceId={space.id}
          spaceName={space.name}
          spaceKind={space.kind}
          spaceCurrency={space.currency}
          currentUserId={userId}
          canWrite={canWrite}
          members={members.map(m => ({ id: m.user_id, name: m.label }))}
        />
      </main>
    </StitchPage>
  );
}
