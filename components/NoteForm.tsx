'use client';

import { useActionState, useId, useState } from 'react';
import Link from 'next/link';
import { createNoteAction } from '@/app/note-actions';

export function NoteForm({
  spaceId,
  defaultDate,
}: {
  spaceId: string;
  defaultDate?: string;
}) {
  const [state, action, pending] = useActionState(createNoteAction, { error: '' });
  const key = useId().replace(/[^a-zA-Z0-9_-]/g, '') + '-' + Date.now().toString(36);
  const [kind, setKind] = useState<'note' | 'reminder' | 'event'>('reminder');

  return (
    <form action={action} className="stitch-card liquid-glass form-card">
      <input type="hidden" name="space_id" value={spaceId} />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="idempotency_key" value={key.length >= 8 ? key : `note-${key}000`} />

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
        {(['note', 'reminder', 'event'] as const).map(k => (
          <button
            key={k}
            type="button"
            onClick={() => setKind(k)}
            className={`chip ${kind === k ? 'chip-active' : 'chip-default'}`}
            style={{ justifyContent: 'center', textTransform: 'capitalize' }}
          >
            {k}
          </button>
        ))}
      </div>

      <label className="field">
        <span>Title</span>
        <input name="title" maxLength={120} required placeholder="e.g. Electricity bill due" />
      </label>

      <label className="field">
        <span>Description (optional)</span>
        <input name="body" maxLength={2000} placeholder="Add checklist or details" />
      </label>

      <div className="field-row">
        <label className="field">
          <span>Date (optional)</span>
          <input type="date" name="due_date" className="mono" defaultValue={defaultDate || ''} />
        </label>
        <label className="field">
          <span>Time (optional)</span>
          <input type="time" name="due_time" className="mono" />
        </label>
      </div>

      <div className="field-row">
        <label className="field">
          <span>Reminder offset</span>
          <select name="reminder_offset" defaultValue="on_day">
            <option value="none">No alarm</option>
            <option value="on_day">On the day</option>
            <option value="1d_before">1 day before</option>
            <option value="3d_before">3 days before</option>
            <option value="1w_before">1 week before</option>
          </select>
        </label>
        <label className="field">
          <span>Repeat</span>
          <select name="repeat_rule" defaultValue="none">
            <option value="none">Does not repeat</option>
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
            <option value="monthly">Monthly</option>
            <option value="yearly">Yearly</option>
          </select>
        </label>
      </div>

      {state.error && <p className="error-box" role="alert">{state.error}</p>}

      <div className="form-actions">
        <Link href={`/spaces/${spaceId}/notes`} className="btn btn-secondary">Cancel</Link>
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? 'Saving…' : 'Save Item'}
        </button>
      </div>
    </form>
  );
}
