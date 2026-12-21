'use client';

import { useActionState, useState } from 'react';
import { Check, Copy, MailPlus, MessageCircle, Share2 } from 'lucide-react';
import { createInvitationAction } from '@/app/invite-actions';

export function InviteFormClient({
  spaceId,
  spaceName,
  isOwner,
}: {
  spaceId: string;
  spaceName: string;
  isOwner: boolean;
}) {
  const [state, action, pending] = useActionState(createInvitationAction, { error: '' });
  const [copied, setCopied] = useState(false);

  const shareText = state.inviteLink
    ? `You are invited to join "${spaceName}" on Spaces: ${state.inviteLink}`
    : '';

  const copyLink = async () => {
    if (!state.inviteLink) return;
    try {
      await navigator.clipboard.writeText(state.inviteLink);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked; link remains visible
    }
  };

  const nativeShare = async () => {
    if (!state.inviteLink || typeof navigator === 'undefined' || !navigator.share) return;
    try {
      await navigator.share({
        title: `Join ${spaceName} on Spaces`,
        text: `You are invited to join "${spaceName}" on Spaces.`,
        url: state.inviteLink,
      });
    } catch {
      // Cancelled
    }
  };

  return (
    <form action={action} className="stitch-card liquid-glass form-card">
      <h2 style={{ fontSize: 15.5 }}>Invite to {spaceName}</h2>
      <input type="hidden" name="space_id" value={spaceId} />

      <div className="field-row">
        <label className="field">
          <span>Google account email</span>
          <input type="email" name="email" required placeholder="name@gmail.com" />
        </label>
        <label className="field">
          <span>Role</span>
          <select name="role" defaultValue="member">
            <option value="viewer">Viewer (read-only)</option>
            <option value="member">Member (add/edit own)</option>
            {isOwner && <option value="admin">Admin (manage space)</option>}
          </select>
        </label>
      </div>

      <p className="muted small">
        Direct Google Drive access defaults to Viewer for this single room folder only. Invites expire after 7 days and work once.
      </p>

      {state.error && <p className="error-box" role="alert">{state.error}</p>}

      {state.inviteLink && (
        <div className="notice" role="status">
          <strong>Single-use invitation link created</strong>
          <p className="mono small" style={{ wordBreak: 'break-all', marginTop: 4 }}>{state.inviteLink}</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
            <button type="button" onClick={copyLink} className="chip chip-default">
              {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
              <span>{copied ? 'Copied' : 'Copy Link'}</span>
            </button>
            <a
              href={`https://wa.me/?text=${encodeURIComponent(shareText)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="chip chip-default"
            >
              <MessageCircle size={13} aria-hidden="true" />
              <span>WhatsApp</span>
            </a>
            <button type="button" onClick={nativeShare} className="chip chip-default">
              <Share2 size={13} aria-hidden="true" />
              <span>Share</span>
            </button>
          </div>
        </div>
      )}

      <button type="submit" className="btn btn-primary" disabled={pending}>
        <MailPlus size={16} aria-hidden="true" />
        <span>{pending ? 'Creating…' : 'Create Invite Link'}</span>
      </button>
    </form>
  );
}
