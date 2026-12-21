import { requireSpace } from '@/lib/space-guard';
import { loadSpaceFilesData } from '@/lib/files-data';
import { StitchHeader, StitchPage } from '@/components/StitchShell';
import { SpaceUnavailable } from '@/components/SpaceUnavailable';
import { ProblemView } from '@/components/EntryView';
import { FileTransferClient } from '@/components/FileTransferClient';

export const dynamic = 'force-dynamic';

export default async function FileTransferPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const g = await requireSpace(spaceId);
  if (!g.ok) return g.kind === 'error' ? <ProblemView message={g.message} /> : <SpaceUnavailable personalId={g.personalId} />;
  const { space, spaces } = g;
  const { files } = await loadSpaceFilesData(space.id);
  const destinations = spaces.filter(s => s.id !== space.id && (s.role === 'owner' || s.role === 'admin' || s.role === 'member'));

  return (
    <StitchPage>
      <StitchHeader backHref={`/spaces/${space.id}/files`} title="Copy / Move File" subtitle={`From ${space.name}`} />
      <main className="stitch-main">
        <FileTransferClient sourceSpace={space} files={files} destinations={destinations} />
      </main>
    </StitchPage>
  );
}
