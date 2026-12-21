import Link from 'next/link';
import { redirect } from 'next/navigation';
import { LockKeyhole, Search } from 'lucide-react';
import { loadSessionAndSpaces } from '@/lib/data';
import { getRoomImage } from '@/lib/rooms';
import { PreviewBanner, StitchHeader, StitchPage } from '@/components/StitchShell';
import { ProblemView } from '@/components/EntryView';

export const dynamic = 'force-dynamic';
type Query = Record<string, string | string[] | undefined>;

export default async function GlobalSearchPage({ searchParams }: { searchParams: Promise<Query> }) {
  const q = await searchParams;
  const session = await loadSessionAndSpaces();
  if (session.status === 'unconfigured' || session.status === 'unauthenticated') redirect('/');
  if (session.status === 'error') return <ProblemView message={session.message} />;

  const query = typeof q.q === 'string' ? q.q.trim() : '';
  const matches = query
    ? session.spaces.filter(s => s.name.toLowerCase().includes(query.toLowerCase()))
    : session.spaces;

  return (
    <StitchPage>
      <StitchHeader backHref="/" title="Global Search" />
      <main className="stitch-main">
        <form method="get" action="/search" style={{ display: 'flex', gap: 8 }}>
          <input
            type="search"
            name="q"
            defaultValue={query}
            placeholder="Search your rooms..."
            className="field"
            style={{
              flex: 1,
              minHeight: 44,
              padding: '0 14px',
              borderRadius: 9999,
              background: 'rgba(8, 6, 11, 0.85)',
              border: '1px solid var(--border-chrome)',
              color: 'var(--ivory)',
            }}
          />
          <button type="submit" className="btn btn-primary" aria-label="Search">
            <Search size={17} aria-hidden="true" />
          </button>
        </form>

        <div className="filter-row">
          {['Spaces', 'Expenses', 'Notes', 'Reminders', 'Files'].map((t, i) => (
            <span key={t} className={`chip ${i === 0 ? 'chip-active' : 'chip-default'}`}>{t}</span>
          ))}
        </div>

        <PreviewBanner text="Space name search is live now. Cross-space expense, note, and file search arrives in Slice 13." />

        <section className="stitch-card liquid-glass" style={{ padding: '6px 16px' }}>
          {matches.length > 0 ? matches.map(space => (
            <Link key={space.id} href={`/spaces/${space.id}`} className="stitch-row">
              <div className="stitch-row-left">
                <img src={getRoomImage(space)} alt="" className="sidebar-thumb" style={{ width: 36, height: 32, borderRadius: 10, objectFit: 'cover' }} />
                <div>
                  <p style={{ fontWeight: 600, fontSize: 14 }}>{space.name}</p>
                  <p className="muted small">{space.kind === 'personal' ? 'Private Vault' : `Shared · ${space.currency}`}</p>
                </div>
              </div>
              {space.kind === 'personal' && <LockKeyhole size={15} style={{ color: 'var(--champagne)' }} aria-hidden="true" />}
            </Link>
          )) : (
            <p className="muted small" style={{ padding: '16px 0', textAlign: 'center' }}>
              No accessible spaces match &ldquo;{query}&rdquo;.
            </p>
          )}
        </section>
      </main>
    </StitchPage>
  );
}
