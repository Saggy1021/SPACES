import Link from 'next/link';
import { LockKeyhole } from 'lucide-react';
import { StitchHeader, StitchPage } from '@/components/StitchShell';

export function SpaceUnavailable({ personalId }: { personalId: string }) {
  return (
    <StitchPage withDock dockActive="room" roomHref={`/spaces/${personalId}`} quickSpaceId={personalId}>
      <StitchHeader backHref="/" title="Unavailable" />
      <main className="stitch-main">
        <div className="stitch-card liquid-glass empty-state">
          <div className="empty-icon"><LockKeyhole size={22} aria-hidden="true" /></div>
          <h1>Space unavailable</h1>
          <p>This space does not exist or you no longer have access.</p>
          <Link href="/" className="btn btn-primary">Return to All Spaces</Link>
        </div>
      </main>
    </StitchPage>
  );
}
