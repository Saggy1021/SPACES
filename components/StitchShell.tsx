'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowRightLeft,
  Box,
  FileUp,
  LayoutGrid,
  Plus,
  Receipt,
  ScanLine,
  StickyNote,
  Users,
  X,
} from 'lucide-react';
import { MotionBackground } from './MotionCanvas';

type DockKey = 'spaces' | 'room' | 'people' | 'none';

export function StitchPage({
  children,
  wide = false,
  withDock = false,
  dockActive = 'spaces',
  roomHref,
  quickSpaceId,
  motion = true,
  className = '',
}: {
  children: ReactNode;
  wide?: boolean;
  withDock?: boolean;
  dockActive?: DockKey;
  roomHref?: string;
  quickSpaceId?: string;
  motion?: boolean;
  className?: string;
}) {
  const [quickOpen, setQuickOpen] = useState(false);

  return (
    <>
      <MotionBackground enabled={motion} />
      <div
        className={`stitch-frame${wide ? ' wide' : ''}${withDock ? ' has-dock' : ''}${className ? ` ${className}` : ''}`}
      >
        {children}
      </div>

      {withDock && (
        <>
          <nav aria-label="Global Navigation" className="stitch-dock-wrap">
            <div className="stitch-dock liquid-glass-pill">
              <Link
                href="/"
                className={`stitch-dock-item${dockActive === 'spaces' ? ' active' : ''}`}
                aria-current={dockActive === 'spaces' ? 'page' : undefined}
              >
                <LayoutGrid size={18} aria-hidden="true" />
                <span>Spaces</span>
              </Link>
              <Link
                href={roomHref || '/'}
                className={`stitch-dock-item${dockActive === 'room' ? ' active' : ''}`}
                aria-current={dockActive === 'room' ? 'page' : undefined}
              >
                <Box size={18} aria-hidden="true" />
                <span>Room</span>
              </Link>
              <Link
                href="/people"
                className={`stitch-dock-item${dockActive === 'people' ? ' active' : ''}`}
                aria-current={dockActive === 'people' ? 'page' : undefined}
              >
                <Users size={18} aria-hidden="true" />
                <span>People</span>
              </Link>
              <button
                type="button"
                className="stitch-dock-fab"
                aria-label="Quick Add"
                aria-expanded={quickOpen}
                onClick={() => setQuickOpen(v => !v)}
              >
                {quickOpen ? <X size={18} aria-hidden="true" /> : <Plus size={19} aria-hidden="true" />}
              </button>
            </div>
          </nav>

          {quickOpen && (
            <div
              className="quick-sheet-backdrop"
              role="dialog"
              aria-modal="true"
              aria-label="Quick Add"
              onClick={() => setQuickOpen(false)}
            >
              <div
                className="quick-sheet liquid-glass"
                onClick={e => e.stopPropagation()}
              >
                <div className="quick-sheet-head">
                  <strong>Quick Add</strong>
                  <button
                    type="button"
                    className="stitch-icon-btn sm"
                    aria-label="Close"
                    onClick={() => setQuickOpen(false)}
                  >
                    <X size={16} aria-hidden="true" />
                  </button>
                </div>
                <div className="quick-sheet-grid">
                  <Link href="/spaces/new" className="quick-sheet-tile" onClick={() => setQuickOpen(false)}>
                    <Plus size={18} aria-hidden="true" />
                    <span>New Space</span>
                  </Link>
                  {quickSpaceId && (
                    <>
                      <Link
                        href={`/spaces/${quickSpaceId}/expenses/new`}
                        className="quick-sheet-tile"
                        onClick={() => setQuickOpen(false)}
                      >
                        <Receipt size={18} aria-hidden="true" />
                        <span>Add Expense</span>
                      </Link>
                      <Link
                        href={`/spaces/${quickSpaceId}/expenses/scan`}
                        className="quick-sheet-tile"
                        onClick={() => setQuickOpen(false)}
                      >
                        <ScanLine size={18} aria-hidden="true" />
                        <span>Scan Receipt</span>
                      </Link>
                      <Link
                        href={`/spaces/${quickSpaceId}/notes/new`}
                        className="quick-sheet-tile"
                        onClick={() => setQuickOpen(false)}
                      >
                        <StickyNote size={18} aria-hidden="true" />
                        <span>Note / Event</span>
                      </Link>
                      <Link
                        href={`/spaces/${quickSpaceId}/files/upload`}
                        className="quick-sheet-tile"
                        onClick={() => setQuickOpen(false)}
                      >
                        <FileUp size={18} aria-hidden="true" />
                        <span>Upload File</span>
                      </Link>
                      <Link
                        href={`/spaces/${quickSpaceId}/transfer`}
                        className="quick-sheet-tile"
                        onClick={() => setQuickOpen(false)}
                      >
                        <ArrowRightLeft size={18} aria-hidden="true" />
                        <span>Copy / Move</span>
                      </Link>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </>
  );
}

export function StitchHeader({
  backHref,
  backLabel = 'Back',
  title,
  subtitle,
  right,
  align = 'center',
}: {
  backHref?: string;
  backLabel?: string;
  title: string;
  subtitle?: string;
  right?: ReactNode;
  align?: 'center' | 'left';
}) {
  return (
    <header className="stitch-header liquid-glass">
      <div className="stitch-header-row">
        {backHref ? (
          <Link href={backHref} className="stitch-icon-btn" aria-label={backLabel}>
            <ArrowLeft size={18} aria-hidden="true" />
          </Link>
        ) : align === 'center' ? (
          <span className="stitch-header-spacer" aria-hidden="true" />
        ) : null}

        <div className={`stitch-header-title${align === 'left' ? ' left' : ''}`}>
          <h1>{title}</h1>
          {subtitle && <p>{subtitle}</p>}
        </div>

        <div className="stitch-header-right">
          {right ?? (align === 'center' ? <span className="stitch-header-spacer" aria-hidden="true" /> : null)}
        </div>
      </div>
    </header>
  );
}

export function PreviewBanner({ text }: { text: string }) {
  return (
    <div className="preview-note" role="status">
      <span className="preview-dot" aria-hidden="true" />
      <span>{text}</span>
    </div>
  );
}
