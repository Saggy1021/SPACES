import Link from 'next/link';
import { redirect } from 'next/navigation';
import { CalendarClock, FileText, LockKeyhole, Receipt, Search, StickyNote } from 'lucide-react';
import { loadSessionAndSpaces } from '@/lib/data';
import { createClient } from '@/lib/supabase/server';
import { getRoomImage } from '@/lib/rooms';
import { money } from '@/lib/spaces';
import { StitchHeader, StitchPage } from '@/components/StitchShell';
import { ProblemView } from '@/components/EntryView';

export const dynamic = 'force-dynamic';
type Query = Record<string, string | string[] | undefined>;

const TYPES = ['All', 'Spaces', 'Expenses', 'Notes', 'Files', 'Expiries'] as const;

export default async function GlobalSearchPage({ searchParams }: { searchParams: Promise<Query> }) {
  const q = await searchParams;
  const session = await loadSessionAndSpaces();
  if (session.status === 'unconfigured' || session.status === 'unauthenticated') redirect('/');
  if (session.status === 'error') return <ProblemView message={session.message} />;

  const query = typeof q.q === 'string' ? q.q.trim() : '';
  const activeType = typeof q.type === 'string' && TYPES.includes(q.type as (typeof TYPES)[number]) ? q.type : 'All';
  const spaceMap = new Map(session.spaces.map(s => [s.id, s]));

  const spaceMatches = query
    ? session.spaces.filter(s => s.name.toLowerCase().includes(query.toLowerCase()))
    : session.spaces;

  const supabase = await createClient();
  const safeLike = query ? `%${query.replace(/[%_]/g, '')}%` : '';

  const [expRes, noteRes, fileRes, expiryRes] = query
    ? await Promise.all([
        activeType === 'All' || activeType === 'Expenses'
          ? supabase.from('expenses').select('id, space_id, title, category, amount_minor, currency, spent_on').ilike('title', safeLike).limit(20)
          : Promise.resolve({ data: [] }),
        activeType === 'All' || activeType === 'Notes'
          ? supabase.from('notes').select('id, space_id, title, kind, due_date').ilike('title', safeLike).limit(20)
          : Promise.resolve({ data: [] }),
        activeType === 'All' || activeType === 'Files'
          ? supabase.from('files').select('id, space_id, name, category').ilike('name', safeLike).limit(20)
          : Promise.resolve({ data: [] }),
        activeType === 'All' || activeType === 'Expiries'
          ? supabase.from('document_expiries').select('id, space_id, title, doc_type, expiry_date').ilike('title', safeLike).limit(20)
          : Promise.resolve({ data: [] }),
      ])
    : [{ data: [] }, { data: [] }, { data: [] }, { data: [] }];

  const expenses = expRes.data ?? [];
  const notes = noteRes.data ?? [];
  const files = fileRes.data ?? [];
  const expiries = expiryRes.data ?? [];

  return (
    <StitchPage>
      <StitchHeader backHref="/" title="Global Search" />
      <main className="stitch-main">
        <form method="get" action="/search" style={{ display: 'flex', gap: 8 }}>
          <input type="hidden" name="type" value={activeType} />
          <input
            type="search"
            name="q"
            defaultValue={query}
            placeholder="Search rooms, expenses, notes, files…"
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
          {TYPES.map(t => (
            <Link
              key={t}
              href={`/search?q=${encodeURIComponent(query)}&type=${t}`}
              className={`chip ${activeType === t ? 'chip-active' : 'chip-default'}`}
            >
              {t}
            </Link>
          ))}
        </div>

        {/* Spaces */}
        {(activeType === 'All' || activeType === 'Spaces') && (
          <section className="stitch-card liquid-glass" style={{ padding: '6px 16px' }}>
            {spaceMatches.length > 0 ? spaceMatches.map(space => (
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
              <p className="muted small" style={{ padding: '12px 0', textAlign: 'center' }}>
                No accessible spaces match &ldquo;{query}&rdquo;.
              </p>
            )}
          </section>
        )}

        {/* Expenses */}
        {query && expenses.length > 0 && (
          <section className="stitch-card liquid-glass" style={{ padding: '10px 16px' }}>
            <h2 className="small muted" style={{ marginBottom: 6 }}>Expenses</h2>
            {expenses.map((e: Record<string, unknown>) => (
              <Link key={String(e.id)} href={`/spaces/${e.space_id}/expenses`} className="stitch-row">
                <div className="stitch-row-left">
                  <Receipt size={16} aria-hidden="true" />
                  <div>
                    <p style={{ fontWeight: 600, fontSize: 13.5 }}>{String(e.title)}</p>
                    <p className="muted small">{spaceMap.get(String(e.space_id))?.name ?? 'Room'} · {String(e.spent_on)}</p>
                  </div>
                </div>
                <span className="mono small">{money(Number(e.amount_minor), String(e.currency))}</span>
              </Link>
            ))}
          </section>
        )}

        {/* Notes & Reminders */}
        {query && notes.length > 0 && (
          <section className="stitch-card liquid-glass" style={{ padding: '10px 16px' }}>
            <h2 className="small muted" style={{ marginBottom: 6 }}>Notes & Reminders</h2>
            {notes.map((n: Record<string, unknown>) => (
              <Link key={String(n.id)} href={`/spaces/${n.space_id}/notes`} className="stitch-row">
                <div className="stitch-row-left">
                  <StickyNote size={16} aria-hidden="true" />
                  <div>
                    <p style={{ fontWeight: 600, fontSize: 13.5 }}>{String(n.title)}</p>
                    <p className="muted small">{spaceMap.get(String(n.space_id))?.name ?? 'Room'} · {String(n.kind)}</p>
                  </div>
                </div>
              </Link>
            ))}
          </section>
        )}

        {/* Files */}
        {query && files.length > 0 && (
          <section className="stitch-card liquid-glass" style={{ padding: '10px 16px' }}>
            <h2 className="small muted" style={{ marginBottom: 6 }}>Files</h2>
            {files.map((f: Record<string, unknown>) => (
              <Link key={String(f.id)} href={`/spaces/${f.space_id}/files`} className="stitch-row">
                <div className="stitch-row-left">
                  <FileText size={16} aria-hidden="true" />
                  <div>
                    <p style={{ fontWeight: 600, fontSize: 13.5 }}>{String(f.name)}</p>
                    <p className="muted small">{spaceMap.get(String(f.space_id))?.name ?? 'Room'} · {String(f.category)}</p>
                  </div>
                </div>
              </Link>
            ))}
          </section>
        )}

        {/* Document Expiries */}
        {query && expiries.length > 0 && (
          <section className="stitch-card liquid-glass" style={{ padding: '10px 16px' }}>
            <h2 className="small muted" style={{ marginBottom: 6 }}>Document Expiries</h2>
            {expiries.map((d: Record<string, unknown>) => (
              <Link key={String(d.id)} href={`/spaces/${d.space_id}/files/expiries`} className="stitch-row">
                <div className="stitch-row-left">
                  <CalendarClock size={16} aria-hidden="true" />
                  <div>
                    <p style={{ fontWeight: 600, fontSize: 13.5 }}>{String(d.title)}</p>
                    <p className="muted small">{spaceMap.get(String(d.space_id))?.name ?? 'Room'} · Expires {String(d.expiry_date)}</p>
                  </div>
                </div>
              </Link>
            ))}
          </section>
        )}
      </main>
    </StitchPage>
  );
}
