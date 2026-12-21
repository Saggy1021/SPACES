'use client';

import { useActionState, useState } from 'react';
import { Check, Copy, MailPlus } from 'lucide-react';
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

  const copyLink = async () => {
    if (!state.inviteLink) return;
    try {
      await navigator.clipboard.writeText(state.inviteLink);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked; link remains selectable below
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
          <button type="button" onClick={copyLink} className="chip chip-default" style={{ marginTop: 8 }}>
            {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
            <span>{copied ? 'Copied' : 'Copy Link'}</span>
          </button>
        </div>
      )}

      <button type="submit" className="btn btn-primary" disabled={pending}>
        <MailPlus size={16} aria-hidden="true" />
        <span>{pending ? 'Creating…' : 'Create Invite Link'}</span>
      </button>
    </form>
  );
}
